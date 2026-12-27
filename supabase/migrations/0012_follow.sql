-- ============================================================================
-- StudentPulse — Step 11: Follow, "For you", & Notifications (0012_follow.sql)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0008_audit_fixes.sql
--
-- Rules (StudentPulseDes.md Part 2, Step 11):
--   - Logged-in students can follow or unfollow:
--       department, level, campus, place, post
--   - NEVER individual students (enforced by CHECK constraint in Postgres).
--   - Follows power the "For you" feed tab and in-app notifications.
--   - Guests have no follows and no notifications.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
--   - follow_create_notification() is NOT callable by anon/authenticated so
--     nobody can spam fake notifications.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. follow_follows
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.follow_follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (
    target_type IN ('department', 'level', 'campus', 'place', 'post')
  ),
  target_id text NOT NULL CHECK (char_length(trim(target_id)) BETWEEN 1 AND 120),
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_follow_follows_user
  ON public.follow_follows (user_id, target_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_follow_follows_target
  ON public.follow_follows (target_type, target_id);

-- ----------------------------------------------------------------------------
-- 2. follow_notifications (in-app notifications; safe relative links only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.follow_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'info' CHECK (
    kind IN ('info', 'post', 'place', 'report', 'system')
  ),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 2 AND 400),
  link_path text CHECK (
    link_path IS NULL OR link_path ~ '^/[^/]'
  ),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_follow_notifications_user_unread
  ON public.follow_notifications (user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Parameterized RPCs (strict search_path, module switch)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.follow_toggle(
  p_target_type text,
  p_target_id text,
  p_label text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_id text := trim(COALESCE(p_target_id, ''));
  v_clean_label text := left(trim(COALESCE(p_label, '')), 120);
  v_is_following boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to follow.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('follow') THEN
    RAISE EXCEPTION 'The follow module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_target_type NOT IN ('department', 'level', 'campus', 'place', 'post') THEN
    RAISE EXCEPTION 'Invalid follow target. You cannot follow individual students.'
      USING ERRCODE = '22023';
  END IF;

  IF v_clean_id = '' OR v_clean_label = '' THEN
    RAISE EXCEPTION 'Follow target ID and label are required.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.follow_follows
     WHERE user_id = v_uid
       AND target_type = p_target_type
       AND target_id = v_clean_id
  ) THEN
    DELETE FROM public.follow_follows
     WHERE user_id = v_uid
       AND target_type = p_target_type
       AND target_id = v_clean_id;
    v_is_following := false;
  ELSE
    INSERT INTO public.follow_follows (user_id, target_type, target_id, label)
    VALUES (v_uid, p_target_type, v_clean_id, v_clean_label)
    ON CONFLICT (user_id, target_type, target_id) DO NOTHING;
    v_is_following := true;
  END IF;

  RETURN jsonb_build_object(
    'target_type', p_target_type,
    'target_id', v_clean_id,
    'is_following', v_is_following
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.follow_mark_notification_read(
  p_notification_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.follow_notifications
     SET is_read = true
   WHERE id = p_notification_id
     AND user_id = v_uid
     AND is_read = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.follow_mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.follow_notifications
     SET is_read = true
   WHERE user_id = v_uid
     AND is_read = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- Internal helper for server/RPC-created notifications (NOT granted to clients).
CREATE OR REPLACE FUNCTION public.follow_create_notification(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link_path text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_clean_link text := NULLIF(trim(COALESCE(p_link_path, '')), '');
BEGIN
  IF v_clean_link IS NOT NULL AND v_clean_link !~ '^/[^/]' THEN
    v_clean_link := NULL;
  END IF;

  INSERT INTO public.follow_notifications (user_id, kind, title, body, link_path)
  VALUES (
    p_user_id,
    CASE WHEN p_kind IN ('info', 'post', 'place', 'report', 'system') THEN p_kind ELSE 'info' END,
    left(trim(p_title), 120),
    left(trim(p_body), 400),
    v_clean_link
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Least-privilege execution grants
REVOKE ALL ON FUNCTION public.follow_toggle(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.follow_mark_notification_read(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.follow_mark_all_notifications_read() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.follow_create_notification(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.follow_toggle(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.follow_mark_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.follow_mark_all_notifications_read() TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.follow_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "follow_follows_read_own" ON public.follow_follows;
CREATE POLICY "follow_follows_read_own"
  ON public.follow_follows FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

DROP POLICY IF EXISTS "follow_notifications_read_own" ON public.follow_notifications;
CREATE POLICY "follow_notifications_read_own"
  ON public.follow_notifications FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

-- All writes must use the parameterized SECURITY DEFINER RPCs above.
REVOKE INSERT, UPDATE, DELETE ON public.follow_follows, public.follow_notifications
  FROM anon, authenticated;
