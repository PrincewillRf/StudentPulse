-- ============================================================================
-- StudentPulse — Phase 4: Product Business Rules (0017_phase4_business_rules.sql)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0016_phase2_reports_and_cleanup.sql
--
-- DO NOT run against studentpulse-live without review.
-- Apply to studentpulse-dev first and verify with manual multi-account checks.
--
-- Rules enforced at database level (never frontend-only):
--   1. Strict 30-minute post edit window from created_at (server now()):
--        - Trigger trg_feed_posts_enforce_edit_window blocks direct UPDATEs by
--          anon/authenticated after 30 minutes (SECURITY DEFINER moderation RPCs
--          are unaffected).
--        - RPC feed_edit_own_post(p_post_id, p_body) enforces ownership,
--          non-removed state, body length, and the 30-minute deadline.
--   2. Voting rules & corrections (Africa/Lagos calendar day, concurrency-safe):
--        - 1 initial vote (does NOT consume the 2-change allowance).
--        - Up to 2 vote changes per eligible user per item per Africa/Lagos day.
--        - Applies to BOTH feed_votes (Notice Confirm/Dispute) and
--          transport_votes (daily fare votes).
--        - Uses pg_advisory_xact_lock to prevent concurrent bypasses.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Strict 30-minute post edit window (trigger + RPC)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feed_enforce_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.body IS DISTINCT FROM OLD.body
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.where_campus_id IS DISTINCT FROM OLD.where_campus_id
       OR NEW.where_spot IS DISTINCT FROM OLD.where_spot
       OR NEW.event_date IS DISTINCT FROM OLD.event_date
       OR NEW.event_time IS DISTINCT FROM OLD.event_time
       OR NEW.event_end_date IS DISTINCT FROM OLD.event_end_date
       OR NEW.event_venue IS DISTINCT FROM OLD.event_venue
       OR NEW.lost_kind IS DISTINCT FROM OLD.lost_kind
       OR NEW.lost_date IS DISTINCT FROM OLD.lost_date
       OR NEW.lost_contact IS DISTINCT FROM OLD.lost_contact
       OR NEW.is_all_campuses IS DISTINCT FROM OLD.is_all_campuses
       OR NEW.narrow_faculty_id IS DISTINCT FROM OLD.narrow_faculty_id
       OR NEW.narrow_department_id IS DISTINCT FROM OLD.narrow_department_id
       OR NEW.narrow_levels IS DISTINCT FROM OLD.narrow_levels
       OR NEW.has_photo IS DISTINCT FROM OLD.has_photo THEN
      IF now() > (OLD.created_at + interval '30 minutes') THEN
        RAISE EXCEPTION 'Posts can only be edited within 30 minutes of creation.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_feed_posts_enforce_edit_window ON public.feed_posts;
CREATE TRIGGER trg_feed_posts_enforce_edit_window
  BEFORE UPDATE ON public.feed_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.feed_enforce_edit_window();

CREATE OR REPLACE FUNCTION public.feed_edit_own_post(
  p_post_id uuid,
  p_body text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_body text := trim(COALESCE(p_body, ''));
  v_post public.feed_posts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('feed') THEN
    RAISE EXCEPTION 'The feed module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF char_length(v_clean_body) < 1 OR char_length(v_clean_body) > 500 THEN
    RAISE EXCEPTION 'Post text must be between 1 and 500 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_post
    FROM public.feed_posts
   WHERE id = p_post_id
     AND removed_at IS NULL
   FOR UPDATE;

  IF v_post.id IS NULL THEN
    RAISE EXCEPTION 'Post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_post.author_id <> v_uid THEN
    RAISE EXCEPTION 'You can only edit your own post.' USING ERRCODE = '42501';
  END IF;

  IF now() > (v_post.created_at + interval '30 minutes') THEN
    RAISE EXCEPTION 'Posts can only be edited within 30 minutes of creation.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.feed_posts
     SET body = v_clean_body,
         updated_at = now()
   WHERE id = p_post_id;

  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.feed_edit_own_post(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feed_edit_own_post(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Notice voting: 1 initial + max 2 changes per item per Africa/Lagos day
-- ----------------------------------------------------------------------------
ALTER TABLE public.feed_votes
  ADD COLUMN IF NOT EXISTS changes_date date
    NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Lagos')::date);

ALTER TABLE public.feed_votes
  ADD COLUMN IF NOT EXISTS changes_today integer
    NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_feed_votes_changes_today_range'
  ) THEN
    ALTER TABLE public.feed_votes
      ADD CONSTRAINT chk_feed_votes_changes_today_range
      CHECK (changes_today >= 0 AND changes_today <= 2);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.feed_cast_notice_vote(
  p_post_id uuid,
  p_vote text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  v_post public.feed_posts%ROWTYPE;
  v_existing public.feed_votes%ROWTYPE;
  v_home_campus text;
  v_in_audience boolean := false;
  v_changes_used integer := 0;
  v_confirms integer := 0;
  v_disputes integer := 0;
  v_total integer := 0;
  v_is_disputed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to vote.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('feed') THEN
    RAISE EXCEPTION 'The feed module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_vote NOT IN ('confirm', 'dispute') THEN
    RAISE EXCEPTION 'Vote must be confirm or dispute.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_post
    FROM public.feed_posts
   WHERE id = p_post_id
     AND removed_at IS NULL
     AND is_hidden_by_reports = false;

  IF v_post.id IS NULL THEN
    RAISE EXCEPTION 'Notice post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_post.type <> 'notice' THEN
    RAISE EXCEPTION 'Voting is only available on Notice posts.' USING ERRCODE = '22023';
  END IF;

  IF v_post.author_id = v_uid THEN
    RAISE EXCEPTION 'You cannot vote on your own notice.' USING ERRCODE = '42501';
  END IF;

  SELECT home_campus_id INTO v_home_campus
    FROM public.profiles_profiles
   WHERE user_id = v_uid
     AND is_deleted = false;

  IF v_home_campus IS NULL THEN
    RAISE EXCEPTION 'Set your home campus to vote.' USING ERRCODE = '42501';
  END IF;

  IF v_post.is_all_campuses THEN
    v_in_audience := true;
  ELSE
    SELECT EXISTS (
      SELECT 1
        FROM public.feed_post_audiences a
       WHERE a.post_id = v_post.id
         AND a.campus_id = v_home_campus
    ) INTO v_in_audience;
  END IF;

  IF NOT v_in_audience THEN
    RAISE EXCEPTION 'Only students on this notice''s campus audience can vote.'
      USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent vote updates from the same user on the same post.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('feed_vote:' || p_post_id::text || ':' || v_uid::text, 0)
  );

  SELECT * INTO v_existing
    FROM public.feed_votes
   WHERE post_id = p_post_id
     AND user_id = v_uid
   FOR UPDATE;

  IF v_existing.post_id IS NULL THEN
    -- Initial vote does NOT consume the 2-change daily allowance.
    INSERT INTO public.feed_votes (post_id, user_id, vote, changes_date, changes_today, updated_at)
    VALUES (p_post_id, v_uid, p_vote, v_today, 0, now());
    v_changes_used := 0;
  ELSIF v_existing.vote = p_vote THEN
    -- Re-sending the same choice is a no-op.
    v_changes_used := CASE WHEN v_existing.changes_date = v_today THEN v_existing.changes_today ELSE 0 END;
  ELSE
    v_changes_used := CASE WHEN v_existing.changes_date = v_today THEN v_existing.changes_today ELSE 0 END;
    IF v_changes_used >= 2 THEN
      RAISE EXCEPTION 'Daily vote change limit reached (2 of 2 used today). Try again tomorrow (Africa/Lagos time).'
        USING ERRCODE = 'P0001';
    END IF;
    v_changes_used := v_changes_used + 1;
    UPDATE public.feed_votes
       SET vote = p_vote,
           changes_date = v_today,
           changes_today = v_changes_used,
           updated_at = now()
     WHERE post_id = p_post_id
       AND user_id = v_uid;
  END IF;

  SELECT
    count(*) FILTER (WHERE vote = 'confirm')::integer,
    count(*) FILTER (WHERE vote = 'dispute')::integer,
    count(*)::integer
    INTO v_confirms, v_disputes, v_total
    FROM public.feed_votes
   WHERE post_id = p_post_id;

  v_is_disputed := (v_total >= 5 AND v_disputes >= 3 AND v_disputes >= v_confirms);

  RETURN jsonb_build_object(
    'confirm_count', v_confirms,
    'dispute_count', v_disputes,
    'total_votes', v_total,
    'is_disputed', v_is_disputed,
    'my_vote', p_vote,
    'changes_used_today', v_changes_used,
    'changes_remaining', GREATEST(0, 2 - v_changes_used),
    'max_changes_per_day', 2
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.feed_cast_notice_vote(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feed_cast_notice_vote(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Transport fare voting: 1 initial + max 2 changes per route per Africa/Lagos day
-- ----------------------------------------------------------------------------
ALTER TABLE public.transport_votes
  ADD COLUMN IF NOT EXISTS changes_today integer
    NOT NULL DEFAULT 0;

ALTER TABLE public.transport_votes
  ADD COLUMN IF NOT EXISTS updated_at timestamptz
    NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_transport_votes_changes_today_range'
  ) THEN
    ALTER TABLE public.transport_votes
      ADD CONSTRAINT chk_transport_votes_changes_today_range
      CHECK (changes_today >= 0 AND changes_today <= 2);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.transport_cast_fare_vote(
  p_route_id text,
  p_amount_naira integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_route_id text := trim(COALESCE(p_route_id, ''));
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  v_route_exists boolean := false;
  v_existing public.transport_votes%ROWTYPE;
  v_vote_id uuid;
  v_changes_used integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to vote on fares.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('transport') THEN
    RAISE EXCEPTION 'The transport module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_amount_naira IS NULL OR p_amount_naira < 50 OR p_amount_naira > 50000 THEN
    RAISE EXCEPTION 'Enter a valid fare between ₦50 and ₦50,000.'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transport_routes
     WHERE id = v_route_id AND is_active = true
  ) INTO v_route_exists;

  IF NOT v_route_exists THEN
    RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Serialize concurrent fare vote updates per user + route + Lagos day.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('transport_vote:' || v_route_id || ':' || v_uid::text || ':' || v_today::text, 0)
  );

  SELECT * INTO v_existing
    FROM public.transport_votes
   WHERE route_id = v_route_id
     AND user_id = v_uid
     AND vote_date = v_today
   FOR UPDATE;

  IF v_existing.id IS NULL THEN
    -- Initial vote today does NOT consume the 2-change daily allowance.
    INSERT INTO public.transport_votes (route_id, user_id, amount_naira, vote_date, changes_today, updated_at)
    VALUES (v_route_id, v_uid, p_amount_naira, v_today, 0, now())
    RETURNING id INTO v_vote_id;
    v_changes_used := 0;
  ELSIF v_existing.amount_naira = p_amount_naira THEN
    v_vote_id := v_existing.id;
    v_changes_used := v_existing.changes_today;
  ELSE
    IF v_existing.changes_today >= 2 THEN
      RAISE EXCEPTION 'Daily vote change limit reached (2 of 2 used today). Try again tomorrow (Africa/Lagos time).'
        USING ERRCODE = 'P0001';
    END IF;
    v_changes_used := v_existing.changes_today + 1;
    UPDATE public.transport_votes
       SET amount_naira = p_amount_naira,
           changes_today = v_changes_used,
           updated_at = now()
     WHERE id = v_existing.id
     RETURNING id INTO v_vote_id;
  END IF;

  RETURN jsonb_build_object(
    'vote_id', v_vote_id,
    'route_id', v_route_id,
    'amount_naira', p_amount_naira,
    'vote_date', v_today,
    'changes_used_today', v_changes_used,
    'changes_remaining', GREATEST(0, 2 - v_changes_used),
    'max_changes_per_day', 2
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.transport_cast_fare_vote(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transport_cast_fare_vote(text, integer) TO authenticated;
