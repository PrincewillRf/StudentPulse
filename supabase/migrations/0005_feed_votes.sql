-- ============================================================================
-- StudentPulse — Step 5b: Confirm & Dispute on Notice Posts (0005_feed_votes.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0002_profiles.sql, 0003_feed.sql
--
-- Rules (StudentPulseDes.md Part 2, Step 5b):
--   - Applies to Notice posts only.
--   - Login required. One vote per account per post (changeable).
--   - Poster cannot vote on their own post.
--   - Voter must have a home campus that is in the post's audience
--     (or any home campus when is_all_campuses = true).
--   - Counts come from feed_votes (never client-supplied numbers).
--   - Disputed rule (immediate, no delay):
--       total >= 5 AND disputes >= 3 AND disputes >= confirms.
--   - Disputed notices appear in the Admin queue via feed_list_disputed_notices(),
--     separate from abuse reports (reports_reports).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. feed_votes table (unique per post + user)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feed_votes (
  post_id uuid NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vote text NOT NULL CHECK (vote IN ('confirm', 'dispute')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_votes_post_vote
  ON public.feed_votes (post_id, vote);

-- ----------------------------------------------------------------------------
-- 2. Vote counts view (safe aggregate — never exposes who voted what)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.feed_notice_vote_counts
WITH (security_invoker = false)
AS
SELECT
  p.id AS post_id,
  count(v.*) FILTER (WHERE v.vote = 'confirm')::integer AS confirm_count,
  count(v.*) FILTER (WHERE v.vote = 'dispute')::integer AS dispute_count,
  count(v.*)::integer AS total_votes,
  (
    p.type = 'notice'
    AND count(v.*) >= 5
    AND count(v.*) FILTER (WHERE v.vote = 'dispute') >= 3
    AND count(v.*) FILTER (WHERE v.vote = 'dispute') >= count(v.*) FILTER (WHERE v.vote = 'confirm')
  ) AS is_disputed
FROM public.feed_posts p
LEFT JOIN public.feed_votes v ON v.post_id = p.id
WHERE p.type = 'notice'
  AND p.removed_at IS NULL
  AND p.is_hidden_by_reports = false
GROUP BY p.id, p.type;

REVOKE ALL ON public.feed_notice_vote_counts FROM PUBLIC;
GRANT SELECT ON public.feed_notice_vote_counts TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Parameterized RPC: cast or change Confirm / Dispute vote
-- ----------------------------------------------------------------------------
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
  v_post public.feed_posts%ROWTYPE;
  v_home_campus text;
  v_in_audience boolean := false;
  v_confirms integer := 0;
  v_disputes integer := 0;
  v_total integer := 0;
  v_is_disputed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to vote.' USING ERRCODE = '42501';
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

  INSERT INTO public.feed_votes (post_id, user_id, vote, updated_at)
  VALUES (p_post_id, v_uid, p_vote, now())
  ON CONFLICT (post_id, user_id) DO UPDATE
    SET vote = EXCLUDED.vote,
        updated_at = now();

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
    'my_vote', p_vote
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Named Admin/Moderator interface: list disputed notices (separate queue)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feed_list_disputed_notices()
RETURNS TABLE (
  post_id uuid,
  body text,
  where_campus_id text,
  is_all_campuses boolean,
  audience_campuses text[],
  confirm_count integer,
  dispute_count integer,
  total_votes integer,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p.id AS post_id,
    p.body,
    p.where_campus_id,
    p.is_all_campuses,
    COALESCE(
      (SELECT array_agg(a.campus_id ORDER BY a.campus_id)
         FROM public.feed_post_audiences a
        WHERE a.post_id = p.id),
      '{}'::text[]
    ) AS audience_campuses,
    vc.confirm_count,
    vc.dispute_count,
    vc.total_votes,
    p.created_at
  FROM public.feed_notice_vote_counts vc
  JOIN public.feed_posts p ON p.id = vc.post_id
  WHERE vc.is_disputed = true
    AND (
      public.core_is_moderator()
      OR (
        public.core_is_active_admin(NULL, 'feed')
        AND (
          p.is_all_campuses = true
          OR EXISTS (
            SELECT 1
              FROM public.feed_post_audiences a
             WHERE a.post_id = p.id
               AND public.core_is_active_admin(a.campus_id, 'feed')
          )
        )
      )
    )
  ORDER BY vc.dispute_count DESC, p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.feed_cast_notice_vote(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.feed_list_disputed_notices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.feed_cast_notice_vote(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.feed_list_disputed_notices() TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.feed_votes ENABLE ROW LEVEL SECURITY;

-- Users can read ONLY their own vote row; aggregate counts come from
-- public.feed_notice_vote_counts so individual voters stay private.
CREATE POLICY "feed_votes_read_own"
  ON public.feed_votes FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

-- Inserts/updates happen through feed_cast_notice_vote() RPC which enforces
-- home campus audience, non-author rule, and Notice-only rule.
REVOKE INSERT, UPDATE, DELETE ON public.feed_votes FROM anon, authenticated;
