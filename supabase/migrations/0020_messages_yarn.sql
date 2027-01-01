-- ============================================================================
-- Migration 0020: Yarn (Dormant Lightweight 24-Hour Messaging Module)
-- ============================================================================
-- Apply on studentpulse-dev ONLY (never studentpulse-live).
-- Idempotent: safe to re-run.
--
-- IMPORTANT:
--   - Keeps core_modules.messages.is_enabled = false (switched OFF by default).
--   - Update Terms & Privacy Policy before switching Yarn ON in /moderator.
--   - Portable standard PostgreSQL (uses public.core_current_user_id() wrapper,
--     never direct auth.uid()).
--   - All SECURITY DEFINER functions pin `SET search_path = ''`, check auth
--     BEFORE row lookup, and revoke PUBLIC/anon EXECUTE.
--
-- Core rules:
--   1. 1-on-1 text-only DMs ("Yarn"), 1 to 500 chars, max 60 msgs / 24h / user.
--   2. Every message expires 24 hours after sending (`expires_at`).
--      - Active queries strictly filter `expires_at > now()`.
--      - `messages_purge_expired()` physically deletes expired rows EXCEPT
--        threads with `has_open_report = true` (evidence hold until moderator
--        resolves the report).
--      - Sending a message also performs lightweight opportunistic cleanup
--        (up to 100 expired unreported rows) so wiping works even without cron.
--   3. Block + Report built into every thread:
--      - Blocked users cannot message each other in either direction.
--      - Reporting sets `has_open_report = true`, preserving the thread until
--        a moderator resolves the report.
--   4. Moderator-only inspection of REPORTED threads:
--      - Admins NEVER see Yarn threads, messages, or reports.
--      - Moderators can open ONLY threads with `has_open_report = true`.
--      - Every moderator open permanently logs `view_reported_yarn` in
--        `core_audit_log` (reason required, >= 5 chars, non-reversible).
--      - Resolving a report clears the hold and immediately purges expired
--        messages in that thread.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Update module metadata in core_modules (keep is_enabled = false!)
-- ----------------------------------------------------------------------------
UPDATE public.core_modules
   SET label = 'Yarn (Messages)',
       description = 'Lightweight 1-on-1 text chats that auto-wipe after 24 hours (reported threads held for moderators). Kept OFF in v1.',
       settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object(
         'brand_name', 'Yarn',
         'retention_hours', 24,
         'max_message_length', 500,
         'daily_message_limit', 60
       ),
       updated_at = now()
 WHERE id = 'messages';

-- ----------------------------------------------------------------------------
-- 1. Tables owned by the messages (Yarn) module
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  user_a_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  has_open_report boolean NOT NULL DEFAULT false,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_threads_distinct_users CHECK (user_a_id <> user_b_id),
  CONSTRAINT messages_threads_canonical_pair CHECK (user_a_id < user_b_id),
  CONSTRAINT messages_threads_unique_pair UNIQUE (user_a_id, user_b_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_threads_user_a
  ON public.messages_threads (user_a_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_threads_user_b
  ON public.messages_threads (user_b_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_threads_reported
  ON public.messages_threads (has_open_report, last_message_at DESC)
  WHERE has_open_report = true;

CREATE TABLE IF NOT EXISTS public.messages_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.messages_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_messages_messages_thread_expires
  ON public.messages_messages (thread_id, created_at ASC)
  WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_messages_expires_at
  ON public.messages_messages (expires_at);

CREATE TABLE IF NOT EXISTS public.messages_blocks (
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT messages_blocks_not_self CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS public.messages_thread_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.messages_threads(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('Spam', 'Abusive', 'False info', 'Off-topic', 'Other')),
  note text CHECK (note IS NULL OR char_length(trim(note)) <= 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_reports_open
  ON public.messages_thread_reports (status, created_at DESC)
  WHERE status = 'open';

-- ----------------------------------------------------------------------------
-- 2. Internal helper: purge expired messages outside reported evidence holds
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_purge_expired()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_deleted_messages integer := 0;
  v_deleted_threads integer := 0;
BEGIN
  -- When invoked via PostgREST by a user, require moderator role.
  IF current_user IN ('anon', 'authenticated')
     AND (v_uid IS NULL OR NOT public.core_is_moderator()) THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.messages_messages m
   USING public.messages_threads t
   WHERE m.thread_id = t.id
     AND t.has_open_report = false
     AND m.expires_at <= now();
  GET DIAGNOSTICS v_deleted_messages = ROW_COUNT;

  -- Remove completely empty unreported threads so zero stale metadata lingers.
  DELETE FROM public.messages_threads t
   WHERE t.has_open_report = false
     AND NOT EXISTS (
       SELECT 1 FROM public.messages_messages m WHERE m.thread_id = t.id
     )
     AND t.last_message_at <= (now() - interval '24 hours');
  GET DIAGNOSTICS v_deleted_threads = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_messages', v_deleted_messages,
    'deleted_threads', v_deleted_threads
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Student RPCs (strictly gated on core_is_module_enabled('messages'))
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_search_recipients(
  p_query text
)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  home_campus_id text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_q text := trim(COALESCE(p_query, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to use Yarn.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF char_length(v_q) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.user_id,
    p.display_name,
    p.home_campus_id
  FROM public.profiles_profiles p
  WHERE p.user_id <> v_uid
    AND p.display_name ILIKE ('%' || replace(replace(v_q, '%', ''), '_', '') || '%')
    AND NOT EXISTS (
      SELECT 1 FROM public.messages_blocks b
       WHERE (b.blocker_id = v_uid AND b.blocked_id = p.user_id)
          OR (b.blocker_id = p.user_id AND b.blocked_id = v_uid)
    )
  ORDER BY p.display_name ASC
  LIMIT 15;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_list_my_threads()
RETURNS TABLE (
  thread_id uuid,
  peer_id uuid,
  peer_display_name text,
  last_message_body text,
  last_message_at timestamptz,
  last_message_expires_at timestamptz,
  is_blocked_by_me boolean,
  has_blocked_me boolean,
  has_open_report_by_me boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to open Yarn.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT
    t.id AS thread_id,
    CASE WHEN t.user_a_id = v_uid THEN t.user_b_id ELSE t.user_a_id END AS peer_id,
    COALESCE(p.display_name, 'Student') AS peer_display_name,
    last_m.body AS last_message_body,
    COALESCE(last_m.created_at, t.last_message_at) AS last_message_at,
    last_m.expires_at AS last_message_expires_at,
    EXISTS (
      SELECT 1 FROM public.messages_blocks b
       WHERE b.blocker_id = v_uid
         AND b.blocked_id = (CASE WHEN t.user_a_id = v_uid THEN t.user_b_id ELSE t.user_a_id END)
    ) AS is_blocked_by_me,
    EXISTS (
      SELECT 1 FROM public.messages_blocks b
       WHERE b.blocker_id = (CASE WHEN t.user_a_id = v_uid THEN t.user_b_id ELSE t.user_a_id END)
         AND b.blocked_id = v_uid
    ) AS has_blocked_me,
    EXISTS (
      SELECT 1 FROM public.messages_thread_reports r
       WHERE r.thread_id = t.id
         AND r.reporter_id = v_uid
         AND r.status = 'open'
    ) AS has_open_report_by_me
  FROM public.messages_threads t
  LEFT JOIN public.profiles_profiles p
    ON p.user_id = (CASE WHEN t.user_a_id = v_uid THEN t.user_b_id ELSE t.user_a_id END)
  LEFT JOIN LATERAL (
    SELECT m.body, m.created_at, m.expires_at
      FROM public.messages_messages m
     WHERE m.thread_id = t.id
       AND m.expires_at > now()
     ORDER BY m.created_at DESC
     LIMIT 1
  ) last_m ON true
  WHERE (t.user_a_id = v_uid OR t.user_b_id = v_uid)
    AND last_m.created_at IS NOT NULL
  ORDER BY last_m.created_at DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_get_thread_messages(
  p_thread_id uuid
)
RETURNS TABLE (
  message_id uuid,
  sender_id uuid,
  body text,
  created_at timestamptz,
  expires_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_thread public.messages_threads%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to read Yarn messages.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_thread FROM public.messages_threads WHERE id = p_thread_id;
  IF v_thread.id IS NULL THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_thread.user_a_id <> v_uid AND v_thread.user_b_id <> v_uid THEN
    RAISE EXCEPTION 'Not authorized to view this conversation.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.id AS message_id,
    m.sender_id,
    m.body,
    m.created_at,
    m.expires_at
  FROM public.messages_messages m
  WHERE m.thread_id = p_thread_id
    AND m.expires_at > now()
  ORDER BY m.created_at ASC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_send_message(
  p_recipient_id uuid,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean text := trim(COALESCE(p_body, ''));
  v_a uuid;
  v_b uuid;
  v_thread_id uuid;
  v_sent_24h integer := 0;
  v_msg_id uuid;
  v_expires_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to send a Yarn.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_recipient_id IS NULL OR p_recipient_id = v_uid THEN
    RAISE EXCEPTION 'Pick another student to Yarn with.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean) < 1 OR char_length(v_clean) > 500 THEN
    RAISE EXCEPTION 'Message must be between 1 and 500 characters.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_recipient_id) THEN
    RAISE EXCEPTION 'Recipient not found.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.messages_blocks b
     WHERE (b.blocker_id = v_uid AND b.blocked_id = p_recipient_id)
        OR (b.blocker_id = p_recipient_id AND b.blocked_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'You cannot message this student right now.' USING ERRCODE = '42501';
  END IF;

  -- Daily rate limit per sender (60 messages / 24h)
  SELECT count(*)::integer INTO v_sent_24h
    FROM public.messages_messages
   WHERE sender_id = v_uid
     AND created_at >= (now() - interval '24 hours');

  IF v_sent_24h >= 60 THEN
    RAISE EXCEPTION 'Daily Yarn limit reached (60 messages per 24 hours). Try again later.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Opportunistic 24-hour wipe (small bounded batch so sends stay fast even without pg_cron)
  DELETE FROM public.messages_messages
   WHERE id IN (
     SELECT m.id
       FROM public.messages_messages m
       JOIN public.messages_threads t ON t.id = m.thread_id
      WHERE t.has_open_report = false
        AND m.expires_at <= now()
      LIMIT 100
   );

  IF v_uid < p_recipient_id THEN
    v_a := v_uid;
    v_b := p_recipient_id;
  ELSE
    v_a := p_recipient_id;
    v_b := v_uid;
  END IF;

  INSERT INTO public.messages_threads (user_a_id, user_b_id, last_message_at)
  VALUES (v_a, v_b, now())
  ON CONFLICT (user_a_id, user_b_id)
  DO UPDATE SET last_message_at = now()
  RETURNING id INTO v_thread_id;

  v_expires_at := now() + interval '24 hours';

  INSERT INTO public.messages_messages (thread_id, sender_id, body, expires_at)
  VALUES (v_thread_id, v_uid, v_clean, v_expires_at)
  RETURNING id INTO v_msg_id;

  RETURN jsonb_build_object(
    'thread_id', v_thread_id,
    'message_id', v_msg_id,
    'expires_at', v_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_set_block(
  p_target_user_id uuid,
  p_blocked boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_target_user_id IS NULL OR p_target_user_id = v_uid THEN
    RAISE EXCEPTION 'Invalid user.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_blocked, true) THEN
    INSERT INTO public.messages_blocks (blocker_id, blocked_id)
    VALUES (v_uid, p_target_user_id)
    ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
  ELSE
    DELETE FROM public.messages_blocks
     WHERE blocker_id = v_uid
       AND blocked_id = p_target_user_id;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_report_thread(
  p_thread_id uuid,
  p_reason text,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_thread public.messages_threads%ROWTYPE;
  v_clean_note text := NULLIF(left(trim(COALESCE(p_note, '')), 300), '');
  v_report_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report a Yarn.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_reason NOT IN ('Spam', 'Abusive', 'False info', 'Off-topic', 'Other') THEN
    RAISE EXCEPTION 'Pick a valid report reason.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_thread
    FROM public.messages_threads
   WHERE id = p_thread_id
   FOR UPDATE;

  IF v_thread.id IS NULL THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_thread.user_a_id <> v_uid AND v_thread.user_b_id <> v_uid THEN
    RAISE EXCEPTION 'Not authorized to report this conversation.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.messages_thread_reports (thread_id, reporter_id, reason, note)
  VALUES (p_thread_id, v_uid, p_reason, v_clean_note)
  RETURNING id INTO v_report_id;

  -- Hold messages from the 24-hour wipe until moderator resolves this report.
  UPDATE public.messages_threads
     SET has_open_report = true
   WHERE id = p_thread_id;

  RETURN v_report_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Moderator-only RPCs (strictly REPORTED threads; every open is logged!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_moderator_list_reported()
RETURNS TABLE (
  report_id uuid,
  thread_id uuid,
  reporter_name text,
  reason text,
  note text,
  message_count integer,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    r.id AS report_id,
    r.thread_id,
    COALESCE(p.display_name, 'Student') AS reporter_name,
    r.reason,
    r.note,
    (
      SELECT count(*)::integer
        FROM public.messages_messages m
       WHERE m.thread_id = r.thread_id
    ) AS message_count,
    r.created_at
  FROM public.messages_thread_reports r
  LEFT JOIN public.profiles_profiles p ON p.user_id = r.reporter_id
  WHERE r.status = 'open'
  ORDER BY r.created_at DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_moderator_view_reported_thread(
  p_thread_id uuid,
  p_reason text
)
RETURNS TABLE (
  message_id uuid,
  sender_name text,
  body text,
  created_at timestamptz,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_reason text := trim(COALESCE(p_reason, ''));
  v_thread public.messages_threads%ROWTYPE;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'Provide a reason (at least 5 characters) — this view is permanently logged.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_thread FROM public.messages_threads WHERE id = p_thread_id;
  IF v_thread.id IS NULL THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_thread.has_open_report THEN
    RAISE EXCEPTION 'Moderators can only open reported Yarn conversations.'
      USING ERRCODE = '42501';
  END IF;

  -- Permanently record every moderator view of a reported conversation.
  PERFORM public.core_write_audit_log(
    'view_reported_yarn',
    'messages',
    'messages_threads',
    p_thread_id::text,
    NULL,
    NULL,
    jsonb_build_object('has_open_report', true),
    false,
    v_clean_reason
  );

  RETURN QUERY
  SELECT
    m.id AS message_id,
    COALESCE(p.display_name, 'Student') AS sender_name,
    m.body,
    m.created_at,
    m.expires_at
  FROM public.messages_messages m
  LEFT JOIN public.profiles_profiles p ON p.user_id = m.sender_id
  WHERE m.thread_id = p_thread_id
  ORDER BY m.created_at ASC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.messages_moderator_resolve_report(
  p_thread_id uuid,
  p_resolution_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_note text := NULLIF(left(trim(COALESCE(p_resolution_note, '')), 300), '');
  v_resolved integer := 0;
  v_purged integer := 0;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.messages_thread_reports
     SET status = 'resolved',
         resolved_by = v_uid,
         resolved_at = now(),
         resolution_note = v_clean_note
   WHERE thread_id = p_thread_id
     AND status = 'open';
  GET DIAGNOSTICS v_resolved = ROW_COUNT;

  IF v_resolved = 0 THEN
    RAISE EXCEPTION 'No open report found for this conversation.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.messages_threads
     SET has_open_report = false
   WHERE id = p_thread_id;

  -- Immediately wipe any messages that already passed their 24-hour expiry during the hold.
  DELETE FROM public.messages_messages
   WHERE thread_id = p_thread_id
     AND expires_at <= now();
  GET DIAGNOSTICS v_purged = ROW_COUNT;

  PERFORM public.core_write_audit_log(
    'resolve_yarn_report',
    'messages',
    'messages_threads',
    p_thread_id::text,
    NULL,
    jsonb_build_object('has_open_report', true),
    jsonb_build_object('has_open_report', false, 'resolved_reports', v_resolved, 'purged_expired_messages', v_purged),
    false,
    v_clean_note
  );

  RETURN jsonb_build_object(
    'resolved_reports', v_resolved,
    'purged_expired_messages', v_purged
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security & Least-Privilege Grants
-- ----------------------------------------------------------------------------
ALTER TABLE public.messages_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages_thread_reports ENABLE ROW LEVEL SECURITY;

-- Restrict direct table access: all reads & writes pass through the audited RPCs above.
REVOKE ALL ON public.messages_threads FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.messages_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.messages_blocks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.messages_thread_reports FROM PUBLIC, anon, authenticated;

-- RPC execution grants (strictly authenticated; internal auth checks enforce roles)
REVOKE EXECUTE ON FUNCTION public.messages_purge_expired() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_search_recipients(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_list_my_threads() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_get_thread_messages(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_send_message(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_set_block(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_report_thread(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_moderator_list_reported() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_moderator_view_reported_thread(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.messages_moderator_resolve_report(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.messages_purge_expired() TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_search_recipients(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_list_my_threads() TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_get_thread_messages(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_send_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_set_block(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_report_thread(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_moderator_list_reported() TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_moderator_view_reported_thread(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.messages_moderator_resolve_report(uuid, text) TO authenticated;

-- Optional: schedule hourly hard-wipe via pg_cron in Supabase SQL Editor once Yarn is turned ON:
-- SELECT cron.schedule('yarn-purge-expired', '0 * * * *', $$SELECT public.messages_purge_expired();$$);
