-- ============================================================================
-- StudentPulse — Step 7: Transport Module Migration (0007_transport.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0002_profiles.sql
-- Uses ONLY core's named SQL helpers:
--   - public.core_current_user_id()
--   - public.core_is_moderator()
--   - public.core_is_active_admin(campus_id, module_id)
--   - public.core_campuses(id) FK reference
--
-- Rules (StudentPulseDes.md Part 3, Step 7):
--   - Six inter-campus routes seeded as data (not hard-coded).
--   - Poll rules:
--       * only votes from the last 7 days count for the active fare
--       * 1 vote per student per route per day (Lagos/WAT calendar day)
--       * extreme outliers ignored statistically in app + sanity bounds in DB
--       * fewer than 5 votes shows "not enough votes yet"
--       * login required to vote
--   - Fare complaints record the amount charged (owned by transport module;
--     Step 10 Complaints reads them through a named interface).
--
-- Security:
--   - RLS enabled on EVERY transport_* table (deny by default).
--   - Individual voter user_id is NEVER exposed publicly (safe view
--     transport_public_votes omits user_id).
--   - Direct INSERT/UPDATE/DELETE on transport_votes are revoked so all writes
--     pass through transport_cast_fare_vote() RPC.
--   - Hard DELETE is revoked for anon and authenticated.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. transport_routes (6 inter-campus routes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transport_routes (
  id text PRIMARY KEY,
  institution_id text NOT NULL DEFAULT 'ebsu',
  from_campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  to_campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_transport_distinct_campuses CHECK (from_campus_id <> to_campus_id)
);

INSERT INTO public.transport_routes (id, institution_id, from_campus_id, to_campus_id, label, sort_order)
VALUES
  ('permsite-ishieke', 'ebsu', 'permsite', 'ishieke', 'Permsite–Ishieke', 1),
  ('permsite-presco',  'ebsu', 'permsite', 'presco',  'Permsite–Presco',  2),
  ('permsite-cas',     'ebsu', 'permsite', 'cas',     'Permsite–CAS',     3),
  ('ishieke-presco',   'ebsu', 'ishieke',  'presco',  'Ishieke–Presco',   4),
  ('ishieke-cas',      'ebsu', 'ishieke',  'cas',     'Ishieke–CAS',      5),
  ('presco-cas',       'ebsu', 'presco',   'cas',     'Presco–CAS',       6)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. transport_votes (1 vote per student per route per Lagos/WAT day)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transport_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id text NOT NULL REFERENCES public.transport_routes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_naira integer NOT NULL CHECK (amount_naira BETWEEN 50 AND 50000),
  vote_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Lagos')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (route_id, user_id, vote_date)
);

CREATE INDEX IF NOT EXISTS idx_transport_votes_route_created
  ON public.transport_votes (route_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transport_votes_user_route_date
  ON public.transport_votes (user_id, route_id, vote_date DESC);

-- Safe aggregate/read view that NEVER exposes user_id (keeps voters private).
CREATE OR REPLACE VIEW public.transport_public_votes
WITH (security_invoker = false)
AS
SELECT
  v.id,
  v.route_id,
  v.amount_naira,
  v.vote_date,
  v.created_at
FROM public.transport_votes v
WHERE v.created_at >= (now() - interval '14 days');

REVOKE ALL ON public.transport_public_votes FROM PUBLIC;
GRANT SELECT ON public.transport_public_votes TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. transport_fare_complaints (records amount charged per route)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transport_fare_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  route_id text NOT NULL REFERENCES public.transport_routes(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_charged integer NOT NULL CHECK (amount_charged BETWEEN 50 AND 50000),
  note text NOT NULL CHECK (char_length(trim(note)) BETWEEN 5 AND 400),
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transport_complaints_route_created
  ON public.transport_fare_complaints (route_id, created_at DESC)
  WHERE removed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPCs (strict search_path, auth & daily-cap enforcement)
-- ----------------------------------------------------------------------------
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
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  v_route_exists boolean := false;
  v_vote_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to vote on fares.'
      USING ERRCODE = '42501';
  END IF;

  IF p_amount_naira IS NULL OR p_amount_naira < 50 OR p_amount_naira > 50000 THEN
    RAISE EXCEPTION 'Enter a valid fare between ₦50 and ₦50,000.'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transport_routes
     WHERE id = trim(p_route_id) AND is_active = true
  ) INTO v_route_exists;

  IF NOT v_route_exists THEN
    RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.transport_votes
     WHERE route_id = trim(p_route_id)
       AND user_id = v_uid
       AND vote_date = v_today
  ) THEN
    RAISE EXCEPTION 'You already voted on this route today. You can vote again tomorrow.'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.transport_votes (route_id, user_id, amount_naira, vote_date)
  VALUES (trim(p_route_id), v_uid, p_amount_naira, v_today)
  RETURNING id INTO v_vote_id;

  RETURN jsonb_build_object(
    'vote_id', v_vote_id,
    'route_id', trim(p_route_id),
    'amount_naira', p_amount_naira,
    'vote_date', v_today
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.transport_submit_fare_complaint(
  p_route_id text,
  p_amount_charged integer,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_note text := trim(COALESCE(p_note, ''));
  v_route_exists boolean := false;
  v_complaint_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report a fare complaint.'
      USING ERRCODE = '42501';
  END IF;

  IF p_amount_charged IS NULL OR p_amount_charged < 50 OR p_amount_charged > 50000 THEN
    RAISE EXCEPTION 'Enter a valid amount charged between ₦50 and ₦50,000.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_note) < 5 OR char_length(v_clean_note) > 400 THEN
    RAISE EXCEPTION 'Describe what happened (5 to 400 characters).'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transport_routes
     WHERE id = trim(p_route_id) AND is_active = true
  ) INTO v_route_exists;

  IF NOT v_route_exists THEN
    RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.transport_fare_complaints (
    route_id, author_id, amount_charged, note
  )
  VALUES (trim(p_route_id), v_uid, p_amount_charged, v_clean_note)
  RETURNING id INTO v_complaint_id;

  RETURN v_complaint_id;
END;
$$;

REVOKE ALL ON FUNCTION public.transport_cast_fare_vote(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transport_submit_fare_complaint(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transport_cast_fare_vote(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transport_submit_fare_complaint(text, integer, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.transport_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_fare_complaints ENABLE ROW LEVEL SECURITY;

-- transport_routes: everyone reads active routes; moderators manage.
CREATE POLICY "transport_routes_read_active"
  ON public.transport_routes FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.core_is_moderator());

CREATE POLICY "transport_routes_moderator_write"
  ON public.transport_routes FOR ALL
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- transport_votes: users read ONLY their own vote rows (public aggregates come
-- from transport_public_votes view with user_id removed).
CREATE POLICY "transport_votes_read_own"
  ON public.transport_votes FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id() OR public.core_is_moderator());

-- All vote writes must pass through transport_cast_fare_vote RPC.
REVOKE INSERT, UPDATE, DELETE ON public.transport_votes FROM anon, authenticated;

-- transport_fare_complaints: everyone reads non-removed complaints;
-- admins/moderators read hidden ones in scope; students insert via RPC.
CREATE POLICY "transport_complaints_read"
  ON public.transport_fare_complaints FOR SELECT
  TO anon, authenticated
  USING (
    removed_at IS NULL
    OR author_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'transport')
  );

CREATE POLICY "transport_complaints_admin_update"
  ON public.transport_fare_complaints FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator() OR public.core_is_active_admin(NULL, 'transport'))
  WITH CHECK (public.core_is_moderator() OR public.core_is_active_admin(NULL, 'transport'));

REVOKE INSERT, DELETE ON public.transport_fare_complaints FROM anon, authenticated;
REVOKE DELETE ON public.transport_routes FROM anon, authenticated;
