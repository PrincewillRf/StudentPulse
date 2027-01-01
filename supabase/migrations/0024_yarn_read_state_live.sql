-- ============================================================================
-- StudentPulse — 0024: Yarn (messages) live read-state & unread counts
-- File: supabase/migrations/0024_yarn_read_state_live.sql
-- Standard PostgreSQL + Supabase Auth. Idempotent (safe to re-run).
--
-- Depends on: 0020_messages_yarn.sql (threads + messages + module switch)
--
-- Adds per-participant, per-thread last_read_at so the UI can show TRUE
-- unread badges, plus parameterized RPCs the polling client calls:
--   * messages_mark_thread_read(uuid)
--   * messages_thread_unread_counts() -> (thread_id, unread_count)
--   * messages_unread_total()         -> integer
--
-- Security model matches 0020: the table has NO direct grants to
-- PUBLIC/anon/authenticated; every access goes through SECURITY DEFINER
-- functions that enforce login, the messages module switch, and thread
-- participation. Yarn remains switched OFF by default.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Read-state table (one row per participant per thread)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages_thread_reads (
  thread_id uuid NOT NULL REFERENCES public.messages_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_thread_reads_user
  ON public.messages_thread_reads (user_id, last_read_at DESC);

ALTER TABLE public.messages_thread_reads ENABLE ROW LEVEL SECURITY;

-- All access is through the definer RPCs below.
REVOKE ALL ON public.messages_thread_reads FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Mark a thread read by the caller (upsert last_read_at = now())
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_mark_thread_read(
  p_thread_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_thread public.messages_threads%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to update Yarn read state.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_thread FROM public.messages_threads WHERE id = p_thread_id;
  IF v_thread.id IS NULL THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_thread.user_a_id <> v_uid AND v_thread.user_b_id <> v_uid THEN
    RAISE EXCEPTION 'Not authorized to update this conversation.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.messages_thread_reads (thread_id, user_id, last_read_at, updated_at)
  VALUES (p_thread_id, v_uid, now(), now())
  ON CONFLICT (thread_id, user_id)
  DO UPDATE SET last_read_at = now(), updated_at = now();

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.messages_mark_thread_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.messages_mark_thread_read(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Per-thread unread counts for the caller.
--    Unread = non-expired messages sent by the OTHER participant after the
--    caller's last_read_at (epoch when the thread was never opened).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_thread_unread_counts()
RETURNS TABLE (
  thread_id uuid,
  unread_count bigint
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
    RAISE EXCEPTION 'Log in required to read Yarn unread state.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RAISE EXCEPTION 'Yarn is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT
    t.id AS thread_id,
    count(m.id)::bigint AS unread_count
  FROM public.messages_threads t
  JOIN public.messages_messages m
    ON m.thread_id = t.id
  LEFT JOIN public.messages_thread_reads r
    ON r.thread_id = t.id
   AND r.user_id = v_uid
  WHERE (t.user_a_id = v_uid OR t.user_b_id = v_uid)
    AND m.sender_id <> v_uid
    AND m.expires_at > now()
    AND m.created_at > COALESCE(r.last_read_at, to_timestamp(0))
  GROUP BY t.id;
END;
$$;

REVOKE ALL ON FUNCTION public.messages_thread_unread_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.messages_thread_unread_counts() TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Total unread across all of the caller's Yarn threads (header badge).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_unread_total()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_total integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT public.core_is_module_enabled('messages') THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(sum(c.unread_count), 0)::integer
    INTO v_total
  FROM public.messages_thread_unread_counts() c;

  RETURN v_total;
END;
$$;

-- The header slot is server-rendered for signed-in users; keep it off anon.
REVOKE ALL ON FUNCTION public.messages_unread_total() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.messages_unread_total() TO authenticated;
