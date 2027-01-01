-- ============================================================================
-- StudentPulse — 0021: Abuse rate limits on user-generated content
-- File: supabase/migrations/0021_abuse_rate_limits.sql
-- (Renumbered from 0019 to avoid a collision with the parallel
--  0019_complaints_moderation_queue.sql change.)
-- Standard PostgreSQL + Supabase. Idempotent (safe to re-run).
--
-- Status: PROPOSED — apply to studentpulse-dev and verify BEFORE production.
-- studentpulse-live remains untouched.
--
-- Why: StudentPulseDes Part 5 and README require rate limits on posting,
-- commenting, reporting and complaints. Voting already has stricter business
-- caps in 0017 (1 initial + max 2 changes/day, advisory locks), so this
-- migration covers the content tables that previously had NO throttle.
--
-- How: a single SECURITY DEFINER trigger function counts the acting user's
-- rows in a rolling window and rejects excess inserts with SQLSTATE P0001 and
-- a message containing "too quickly". Enforcement is in the database, so it
-- applies to every RPC/client path and cannot be bypassed from the UI.
--
-- Limits are deliberately generous for a ~20-student pilot; they stop burst
-- spam/automation, not normal use. Tune after observing real usage.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.core_enforce_insert_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_column text := TG_ARGV[0];                 -- user/author column on the table
  v_window interval := TG_ARGV[1]::interval;   -- rolling window
  v_max integer := TG_ARGV[2]::integer;        -- max existing rows allowed in window
  v_user_id uuid;
  v_count integer;
BEGIN
  -- Extract the acting user from the incoming row without per-table code.
  BEGIN
    v_user_id := (to_jsonb(NEW) ->> v_column)::uuid;
  EXCEPTION
    WHEN invalid_text_representation THEN
      v_user_id := NULL;
  END;

  -- No identifiable user (should not happen on NOT NULL columns, but never
  -- block a legitimate system path): let the table's own constraints decide.
  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  EXECUTE format(
    'SELECT count(*) FROM public.%I
      WHERE %I = $1
        AND created_at > now() - $2',
    TG_TABLE_NAME, v_column
  )
  INTO v_count
  USING v_user_id, v_window;

  IF v_count >= v_max THEN
    RAISE EXCEPTION
      'You are doing that too quickly. Please wait a few minutes and try again.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.core_enforce_insert_rate_limit() FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- Feed posts: tight burst cap + generous hourly cap
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_feed_posts_rate_burst ON public.feed_posts;
CREATE TRIGGER trg_feed_posts_rate_burst
  BEFORE INSERT ON public.feed_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '10 minutes', '5');

DROP TRIGGER IF EXISTS trg_feed_posts_rate_hour ON public.feed_posts;
CREATE TRIGGER trg_feed_posts_rate_hour
  BEFORE INSERT ON public.feed_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '1 hour', '12');

-- ----------------------------------------------------------------------------
-- Comments: burst + hourly
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_comments_rate_burst ON public.comments_comments;
CREATE TRIGGER trg_comments_rate_burst
  BEFORE INSERT ON public.comments_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '10 minutes', '15');

DROP TRIGGER IF EXISTS trg_comments_rate_hour ON public.comments_comments;
CREATE TRIGGER trg_comments_rate_hour
  BEFORE INSERT ON public.comments_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '1 hour', '60');

-- ----------------------------------------------------------------------------
-- Reports (all target types share reports_reports)
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_reports_rate_hour ON public.reports_reports;
CREATE TRIGGER trg_reports_rate_hour
  BEFORE INSERT ON public.reports_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('reporter_id', '1 hour', '20');

-- ----------------------------------------------------------------------------
-- General / fare complaints and their fare-specific records
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_complaints_rate_hour ON public.complaints_complaints;
CREATE TRIGGER trg_complaints_rate_hour
  BEFORE INSERT ON public.complaints_complaints
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '1 hour', '8');

DROP TRIGGER IF EXISTS trg_fare_complaints_rate_hour ON public.transport_fare_complaints;
CREATE TRIGGER trg_fare_complaints_rate_hour
  BEFORE INSERT ON public.transport_fare_complaints
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '1 hour', '8');

-- ----------------------------------------------------------------------------
-- Place reviews
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_places_reviews_rate_hour ON public.places_reviews;
CREATE TRIGGER trg_places_reviews_rate_hour
  BEFORE INSERT ON public.places_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_insert_rate_limit('author_id', '1 hour', '12');

-- ----------------------------------------------------------------------------
-- Manual verification (run on dev after applying):
--   -- As a logged-in user, insert 6 posts quickly; the 6th within 10 minutes
--   -- must fail with P0001 "too quickly":
--   SELECT public.core_current_user_id();
--   -- Then confirm normal single inserts still succeed, and that triggers exist:
--   SELECT event_object_table, trigger_name
--     FROM information_schema.triggers
--    WHERE trigger_name LIKE 'trg_%_rate_%'
--    ORDER BY event_object_table, trigger_name;
-- ----------------------------------------------------------------------------
