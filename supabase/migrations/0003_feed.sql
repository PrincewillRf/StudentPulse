-- ============================================================================
-- StudentPulse — Step 4: Feed Module Migration (0003_feed.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0002_profiles.sql
-- Uses ONLY core's named SQL helpers:
--   - public.core_current_user_id()
--   - public.core_is_moderator()
--   - public.core_is_active_admin(campus_id, module_id)
--   - public.core_campuses(id) FK reference
--
-- Security rules:
--   - RLS enabled on EVERY feed_* table (deny by default).
--   - Guests NEVER see lost_contact or hidden/removed posts.
--   - Authors can edit or soft-delete ONLY their own posts.
--   - Author-deleted posts stay visible to admins for 14 days and
--     moderators for 21 days (enforced directly in RLS).
--   - Hard DELETE is revoked for anon and authenticated.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. feed_posts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feed_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('notice', 'event', 'deal', 'lost', 'other')),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),

  -- Optional "Where" (where it happens — separate from "For:" audience)
  where_campus_id text REFERENCES public.core_campuses(id) ON DELETE SET NULL,
  where_spot text CHECK (where_spot IS NULL OR char_length(trim(where_spot)) <= 120),

  -- Event-specific fields
  event_date date,
  event_time text CHECK (event_time IS NULL OR char_length(trim(event_time)) <= 20),
  event_end_date date,
  event_venue text CHECK (event_venue IS NULL OR char_length(trim(event_venue)) <= 120),

  -- Lost/Found-specific fields (contact is hidden from guests)
  lost_kind text CHECK (lost_kind IS NULL OR lost_kind IN ('lost', 'found')),
  lost_date date,
  lost_contact text CHECK (lost_contact IS NULL OR char_length(trim(lost_contact)) <= 120),

  -- Audience ("For:" row — who the post is for)
  is_all_campuses boolean NOT NULL DEFAULT false,
  narrow_faculty_id uuid REFERENCES public.profiles_faculties(id) ON DELETE SET NULL,
  narrow_department_id uuid REFERENCES public.profiles_departments(id) ON DELETE SET NULL,
  narrow_levels integer[] NOT NULL DEFAULT '{}',

  -- Future images support (guests see placeholder; never exposed yet)
  has_photo boolean NOT NULL DEFAULT false,

  -- Moderation / soft-delete metadata
  report_count integer NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  is_hidden_by_reports boolean NOT NULL DEFAULT false,
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Basic cross-field integrity checks
  CONSTRAINT chk_feed_event_date_required CHECK (
    type <> 'event' OR event_date IS NOT NULL
  ),
  CONSTRAINT chk_feed_event_end_after_start CHECK (
    event_end_date IS NULL OR event_date IS NULL OR event_end_date >= event_date
  ),
  CONSTRAINT chk_feed_lost_kind_required CHECK (
    type <> 'lost' OR lost_kind IN ('lost', 'found')
  ),
  CONSTRAINT chk_feed_narrow_levels_valid CHECK (
    narrow_levels <@ ARRAY[100, 200, 300, 400, 500]::integer[]
  )
);

CREATE INDEX IF NOT EXISTS idx_feed_posts_created
  ON public.feed_posts (created_at DESC)
  WHERE removed_at IS NULL AND is_hidden_by_reports = false;

CREATE INDEX IF NOT EXISTS idx_feed_posts_author
  ON public.feed_posts (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_posts_type_created
  ON public.feed_posts (type, created_at DESC)
  WHERE removed_at IS NULL AND is_hidden_by_reports = false;

-- ----------------------------------------------------------------------------
-- 2. feed_post_audiences (one row per targeted campus)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feed_post_audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
  campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, campus_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_post_audiences_campus
  ON public.feed_post_audiences (campus_id, post_id);

-- ----------------------------------------------------------------------------
-- 3. Safe read view (masks lost_contact for guests)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.feed_public_posts
WITH (security_invoker = true)
AS
SELECT
  p.id,
  p.institution_id,
  p.author_id,
  p.type,
  p.body,
  p.where_campus_id,
  p.where_spot,
  p.event_date,
  p.event_time,
  p.event_end_date,
  p.event_venue,
  p.lost_kind,
  p.lost_date,
  CASE
    WHEN public.core_current_user_id() IS NULL THEN NULL
    ELSE p.lost_contact
  END AS lost_contact,
  p.is_all_campuses,
  p.narrow_faculty_id,
  p.narrow_department_id,
  p.narrow_levels,
  p.has_photo,
  p.report_count,
  p.is_hidden_by_reports,
  p.removed_at,
  p.removed_reason,
  p.removal_source,
  p.created_at,
  p.updated_at
FROM public.feed_posts p;

GRANT SELECT ON public.feed_public_posts TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPC: create post + audience rows atomically
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feed_create_post(
  p_type text,
  p_body text,
  p_where_campus_id text DEFAULT NULL,
  p_where_spot text DEFAULT NULL,
  p_event_date date DEFAULT NULL,
  p_event_time text DEFAULT NULL,
  p_event_end_date date DEFAULT NULL,
  p_event_venue text DEFAULT NULL,
  p_lost_kind text DEFAULT NULL,
  p_lost_date date DEFAULT NULL,
  p_lost_contact text DEFAULT NULL,
  p_is_all_campuses boolean DEFAULT false,
  p_audience_campuses text[] DEFAULT '{}',
  p_narrow_faculty_id uuid DEFAULT NULL,
  p_narrow_department_id uuid DEFAULT NULL,
  p_narrow_levels integer[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_post_id uuid;
  v_campus text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to create a post.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT p_is_all_campuses AND COALESCE(array_length(p_audience_campuses, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Select All campuses or at least one campus audience.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.feed_posts (
    author_id,
    type,
    body,
    where_campus_id,
    where_spot,
    event_date,
    event_time,
    event_end_date,
    event_venue,
    lost_kind,
    lost_date,
    lost_contact,
    is_all_campuses,
    narrow_faculty_id,
    narrow_department_id,
    narrow_levels
  )
  VALUES (
    v_uid,
    p_type,
    trim(p_body),
    NULLIF(trim(COALESCE(p_where_campus_id, '')), ''),
    NULLIF(trim(COALESCE(p_where_spot, '')), ''),
    p_event_date,
    NULLIF(trim(COALESCE(p_event_time, '')), ''),
    p_event_end_date,
    NULLIF(trim(COALESCE(p_event_venue, '')), ''),
    NULLIF(trim(COALESCE(p_lost_kind, '')), ''),
    p_lost_date,
    NULLIF(trim(COALESCE(p_lost_contact, '')), ''),
    p_is_all_campuses,
    p_narrow_faculty_id,
    p_narrow_department_id,
    COALESCE(p_narrow_levels, '{}')
  )
  RETURNING id INTO v_post_id;

  IF NOT p_is_all_campuses THEN
    FOREACH v_campus IN ARRAY p_audience_campuses LOOP
      INSERT INTO public.feed_post_audiences (post_id, campus_id)
      VALUES (v_post_id, v_campus)
      ON CONFLICT (post_id, campus_id) DO NOTHING;
    END LOOP;
  END IF;

  RETURN v_post_id;
END;
$$;

-- Parameterized RPC: author soft-deletes own post (14d admin / 21d mod visibility).
CREATE OR REPLACE FUNCTION public.feed_delete_own_post(p_post_id uuid)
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
    RAISE EXCEPTION 'Log in required.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.feed_posts
     SET removed_at = now(),
         removed_by = v_uid,
         removed_reason = 'Author deleted',
         removal_source = 'author_delete',
         updated_at = now()
   WHERE id = p_post_id
     AND author_id = v_uid
     AND removed_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.feed_create_post(
  text, text, text, text, date, text, date, text, text, date, text,
  boolean, text[], uuid, uuid, integer[]
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.feed_delete_own_post(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.feed_create_post(
  text, text, text, text, date, text, date, text, text, date, text,
  boolean, text[], uuid, uuid, integer[]
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.feed_delete_own_post(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.feed_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_post_audiences ENABLE ROW LEVEL SECURITY;

-- Non-recursive SECURITY DEFINER helper so feed_posts RLS can inspect
-- feed_post_audiences without triggering infinite RLS recursion.
CREATE OR REPLACE FUNCTION public.feed_admin_in_post_audience(p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.feed_post_audiences a
     WHERE a.post_id = p_post_id
       AND public.core_is_active_admin(a.campus_id, 'feed')
  );
$$;

-- Non-recursive SECURITY DEFINER helper so feed_post_audiences RLS can inspect
-- feed_posts visibility without looping back through feed_posts RLS.
CREATE OR REPLACE FUNCTION public.feed_can_view_post(p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.feed_posts p
     WHERE p.id = p_post_id
       AND (
         (p.removed_at IS NULL AND p.is_hidden_by_reports = false)
         OR (p.author_id = public.core_current_user_id() AND p.removal_source IS DISTINCT FROM 'author_delete')
         OR (
           public.core_is_moderator()
           AND (
             p.removal_source IS DISTINCT FROM 'author_delete'
             OR p.removed_at >= (now() - interval '21 days')
           )
         )
         OR (
           public.core_is_active_admin(NULL, 'feed')
           AND (
             p.removal_source IS DISTINCT FROM 'author_delete'
             OR p.removed_at >= (now() - interval '14 days')
           )
           AND (
             p.is_all_campuses = true
             OR public.feed_admin_in_post_audience(p.id)
           )
         )
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.feed_is_post_author(p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.feed_posts p
     WHERE p.id = p_post_id
       AND p.author_id = public.core_current_user_id()
  );
$$;

REVOKE ALL ON FUNCTION public.feed_admin_in_post_audience(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.feed_can_view_post(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.feed_is_post_author(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.feed_admin_in_post_audience(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feed_can_view_post(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feed_is_post_author(uuid) TO authenticated;

-- Prevent authors from tampering with moderation/soft-delete columns via direct UPDATE.
CREATE OR REPLACE FUNCTION public.feed_protect_moderation_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.report_count IS DISTINCT FROM OLD.report_count
       OR NEW.is_hidden_by_reports IS DISTINCT FROM OLD.is_hidden_by_reports
       OR NEW.removed_at IS DISTINCT FROM OLD.removed_at
       OR NEW.removed_by IS DISTINCT FROM OLD.removed_by
       OR NEW.removed_reason IS DISTINCT FROM OLD.removed_reason
       OR NEW.removal_source IS DISTINCT FROM OLD.removal_source
       OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN
      RAISE EXCEPTION 'Moderation and ownership fields cannot be edited directly.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_feed_posts_protect_mod_cols ON public.feed_posts;
CREATE TRIGGER trg_feed_posts_protect_mod_cols
  BEFORE UPDATE ON public.feed_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.feed_protect_moderation_columns();

-- Read policy enforcing public visibility + 14d admin / 21d mod author-delete windows.
CREATE POLICY "feed_posts_select_policy"
  ON public.feed_posts FOR SELECT
  TO anon, authenticated
  USING (
    -- Normal published posts
    (removed_at IS NULL AND is_hidden_by_reports = false)
    -- Author always sees own post (including if hidden by reports, so they know)
    OR (author_id = public.core_current_user_id() AND removal_source IS DISTINCT FROM 'author_delete')
    -- Moderators see hidden posts + author-deleted posts for 21 days
    OR (
      public.core_is_moderator()
      AND (
        removal_source IS DISTINCT FROM 'author_delete'
        OR removed_at >= (now() - interval '21 days')
      )
    )
    -- Admins see scoped hidden posts + author-deleted posts for 14 days
    OR (
      public.core_is_active_admin(NULL, 'feed')
      AND (
        removal_source IS DISTINCT FROM 'author_delete'
        OR removed_at >= (now() - interval '14 days')
      )
      AND (
        is_all_campuses = true
        OR public.feed_admin_in_post_audience(feed_posts.id)
      )
    )
  );

-- Students insert own posts only (prefer feed_create_post RPC for atomicity).
CREATE POLICY "feed_posts_insert_own"
  ON public.feed_posts FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = public.core_current_user_id()
    AND removed_at IS NULL
    AND is_hidden_by_reports = false
  );

-- Authors edit own non-removed posts only.
CREATE POLICY "feed_posts_update_own"
  ON public.feed_posts FOR UPDATE
  TO authenticated
  USING (
    author_id = public.core_current_user_id()
    AND removed_at IS NULL
  )
  WITH CHECK (
    author_id = public.core_current_user_id()
    AND removed_at IS NULL
  );

-- Audience rows follow post visibility and author ownership (non-recursive helpers).
CREATE POLICY "feed_post_audiences_select"
  ON public.feed_post_audiences FOR SELECT
  TO anon, authenticated
  USING (public.feed_can_view_post(feed_post_audiences.post_id));

CREATE POLICY "feed_post_audiences_insert_own"
  ON public.feed_post_audiences FOR INSERT
  TO authenticated
  WITH CHECK (public.feed_is_post_author(feed_post_audiences.post_id));

-- Hard DELETE is strictly blocked for anon and authenticated.
REVOKE DELETE ON public.feed_posts, public.feed_post_audiences
  FROM anon, authenticated;
