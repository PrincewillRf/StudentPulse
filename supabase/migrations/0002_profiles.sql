-- ============================================================================
-- StudentPulse — Step 3: Profiles Module Migration (0002_profiles.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql
-- Uses ONLY core's named SQL helpers:
--   - public.core_current_user_id()
--   - public.core_is_moderator()
--   - public.core_is_active_admin(campus_id, module_id)
--   - public.core_write_audit_log(...)
--   - public.core_campuses(id) FK reference
--
-- Portability note:
--   Standard PostgreSQL tables, constraints, triggers, and RLS.
--
-- Security rules:
--   - RLS enabled on EVERY profiles_* table (deny by default).
--   - Students read/edit ONLY their own profile in full.
--   - Other students and guests NEVER see email or matric_number (public view
--     exposes display_name and boolean has_matric_badge only).
--   - Moderators may view a user's email/matric ONLY via
--     profiles_moderator_view_private(), which logs every view to core_audit_log.
--   - All SECURITY DEFINER functions pin `SET search_path = ''` and use
--     parameterized arguments only (zero dynamic SQL).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Crowdsourced Faculty name records (NOT preset; linked by ID)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles_faculties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  normalized_name text NOT NULL,
  review_status text NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('unreviewed', 'reviewed')),
  merged_into_id uuid REFERENCES public.profiles_faculties(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text
);

-- Prevent exact duplicate active faculty names on the same campus.
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_faculties_campus_norm
  ON public.profiles_faculties (institution_id, campus_id, normalized_name)
  WHERE removed_at IS NULL AND merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_faculties_campus
  ON public.profiles_faculties (campus_id, review_status)
  WHERE removed_at IS NULL AND merged_into_id IS NULL;

-- ----------------------------------------------------------------------------
-- 2. Crowdsourced Department name records (NOT preset; linked by ID)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  faculty_id uuid REFERENCES public.profiles_faculties(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  normalized_name text NOT NULL,
  review_status text NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('unreviewed', 'reviewed')),
  merged_into_id uuid REFERENCES public.profiles_departments(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_departments_campus_norm
  ON public.profiles_departments (institution_id, campus_id, normalized_name)
  WHERE removed_at IS NULL AND merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_departments_campus_faculty
  ON public.profiles_departments (campus_id, faculty_id, review_status)
  WHERE removed_at IS NULL AND merged_into_id IS NULL;

-- ----------------------------------------------------------------------------
-- 3. User profiles (link to name records, NOT copied faculty/dept text)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id text NOT NULL DEFAULT 'ebsu',
  display_name text NOT NULL DEFAULT 'Student'
    CHECK (char_length(trim(display_name)) BETWEEN 2 AND 60),
  home_campus_id text REFERENCES public.core_campuses(id) ON DELETE SET NULL,
  faculty_id uuid REFERENCES public.profiles_faculties(id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.profiles_departments(id) ON DELETE SET NULL,
  level integer CHECK (level IN (100, 200, 300, 400, 500)),
  matric_number text CHECK (
    matric_number IS NULL
    OR char_length(trim(matric_number)) BETWEEN 4 AND 40
  ),
  home_campus_prompt_dismissed boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_home_campus
  ON public.profiles_profiles (home_campus_id)
  WHERE is_deleted = false;

-- Safe public view: exposes display name and boolean badge ONLY (no email, no matric).
CREATE OR REPLACE VIEW public.profiles_public_directory
WITH (security_invoker = false)
AS
SELECT
  p.user_id,
  p.institution_id,
  CASE WHEN p.is_deleted THEN 'Deleted student' ELSE p.display_name END AS display_name,
  CASE WHEN p.is_deleted THEN false ELSE (p.matric_number IS NOT NULL) END AS has_ebsu_badge,
  CASE WHEN p.is_deleted THEN NULL ELSE p.home_campus_id END AS home_campus_id,
  CASE WHEN p.is_deleted THEN NULL ELSE p.level END AS level
FROM public.profiles_profiles p;

REVOKE ALL ON public.profiles_public_directory FROM PUBLIC;
GRANT SELECT ON public.profiles_public_directory TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Saved items (placeholder wired in Step 4 Feed / Step 9 Places)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles_saved (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('post', 'place', 'complaint')),
  target_id text NOT NULL CHECK (char_length(trim(target_id)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_profiles_saved_user
  ON public.profiles_saved (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Helper: normalize names consistently in SQL (matches TypeScript helper)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_normalize_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT trim(regexp_replace(lower(regexp_replace(COALESCE(p_name, ''), '[^a-zA-Z0-9\s]', ' ', 'g')), '\s+', ' ', 'g'));
$$;

-- Trigger to auto-keep normalized_name in sync on insert/update
CREATE OR REPLACE FUNCTION public.profiles_sync_normalized_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.name := trim(regexp_replace(NEW.name, '\s+', ' ', 'g'));
  NEW.normalized_name := public.profiles_normalize_name(NEW.name);
  IF char_length(NEW.normalized_name) < 2 THEN
    RAISE EXCEPTION 'Name must contain at least 2 letters or numbers.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_faculties_norm ON public.profiles_faculties;
CREATE TRIGGER trg_profiles_faculties_norm
  BEFORE INSERT OR UPDATE OF name ON public.profiles_faculties
  FOR EACH ROW EXECUTE FUNCTION public.profiles_sync_normalized_name();

DROP TRIGGER IF EXISTS trg_profiles_departments_norm ON public.profiles_departments;
CREATE TRIGGER trg_profiles_departments_norm
  BEFORE INSERT OR UPDATE OF name ON public.profiles_departments
  FOR EACH ROW EXECUTE FUNCTION public.profiles_sync_normalized_name();

-- Auto-create an empty profile row when a new auth user signs up.
CREATE OR REPLACE FUNCTION public.profiles_handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles_profiles (user_id, display_name)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(left(trim(split_part(COALESCE(NEW.email, ''), '@', 1)), 40), ''),
      'Student'
    )
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.profiles_handle_new_user();

-- ----------------------------------------------------------------------------
-- 6. Admin-safe view (display name, campus, faculty, dept, level — NO matric/email)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_admin_list_member_summary(p_campus_id text)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  home_campus_id text,
  faculty_id uuid,
  department_id uuid,
  level integer,
  has_ebsu_badge boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p.user_id,
    p.display_name,
    p.home_campus_id,
    p.faculty_id,
    p.department_id,
    p.level,
    (p.matric_number IS NOT NULL) AS has_ebsu_badge
  FROM public.profiles_profiles p
  WHERE p.is_deleted = false
    AND p.home_campus_id = p_campus_id
    AND public.core_is_active_admin(p_campus_id, 'profiles');
$$;

REVOKE ALL ON FUNCTION public.profiles_admin_list_member_summary(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profiles_admin_list_member_summary(text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Moderator-only logged view of email & matric number (every view audited!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_moderator_view_private(
  p_target_user_id uuid,
  p_reason text
)
RETURNS TABLE (
  user_id uuid,
  email text,
  matric_number text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason text := trim(COALESCE(p_reason, ''));
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_reason) < 5 THEN
    RAISE EXCEPTION 'Provide a reason (at least 5 characters) to view private account data.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM public.core_write_audit_log(
    'view_private_contact',
    'profiles',
    'profiles_profiles',
    p_target_user_id::text,
    (SELECT p.home_campus_id FROM public.profiles_profiles p WHERE p.user_id = p_target_user_id),
    NULL,
    jsonb_build_object('fields_viewed', jsonb_build_array('email', 'matric_number')),
    false,
    v_reason
  );

  RETURN QUERY
  SELECT
    p.user_id,
    u.email::text,
    p.matric_number
  FROM public.profiles_profiles p
  JOIN auth.users u ON u.id = p.user_id
  WHERE p.user_id = p_target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_moderator_view_private(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profiles_moderator_view_private(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Account deletion (soft-anonymise profile; Server Action removes auth email)
--    Subject to Nigerian lawyer review under NDPA 2023.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_anonymize_own_account()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles_profiles
     SET display_name = 'Deleted student',
         home_campus_id = NULL,
         faculty_id = NULL,
         department_id = NULL,
         level = NULL,
         matric_number = NULL,
         is_deleted = true,
         deleted_at = now(),
         updated_at = now()
   WHERE user_id = v_uid;

  DELETE FROM public.profiles_saved
   WHERE user_id = v_uid;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_anonymize_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profiles_anonymize_own_account() TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Admin/Moderator RPCs for renaming or merging name records (Step 6 ready)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_merge_faculties(
  p_source_id uuid,
  p_target_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_src public.profiles_faculties%ROWTYPE;
  v_tgt public.profiles_faculties%ROWTYPE;
  v_moved integer := 0;
BEGIN
  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_faculties WHERE id = p_source_id;
  SELECT * INTO v_tgt FROM public.profiles_faculties WHERE id = p_target_id;

  IF v_src.id IS NULL OR v_tgt.id IS NULL THEN
    RAISE EXCEPTION 'Faculty record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.core_is_active_admin(v_src.campus_id, 'profiles')
    AND public.core_is_active_admin(v_tgt.campus_id, 'profiles')
  ) THEN
    RAISE EXCEPTION 'Not authorized for both campuses.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles_profiles
     SET faculty_id = p_target_id, updated_at = now()
   WHERE faculty_id = p_source_id;
  GET DIAGNOSTICS v_moved = ROW_COUNT;

  UPDATE public.profiles_departments
     SET faculty_id = p_target_id
   WHERE faculty_id = p_source_id;

  UPDATE public.profiles_faculties
     SET merged_into_id = p_target_id,
         review_status = 'reviewed'
   WHERE id = p_source_id;

  UPDATE public.profiles_faculties
     SET review_status = 'reviewed'
   WHERE id = p_target_id;

  PERFORM public.core_write_audit_log(
    'merge_faculty',
    'profiles',
    'profiles_faculties',
    p_source_id::text,
    v_src.campus_id,
    jsonb_build_object('source_name', v_src.name, 'merged_into_id', NULL),
    jsonb_build_object('target_id', p_target_id, 'target_name', v_tgt.name, 'profiles_updated', v_moved),
    true,
    NULL
  );

  RETURN v_moved;
END;
$$;

CREATE OR REPLACE FUNCTION public.profiles_merge_departments(
  p_source_id uuid,
  p_target_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_src public.profiles_departments%ROWTYPE;
  v_tgt public.profiles_departments%ROWTYPE;
  v_moved integer := 0;
BEGIN
  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_departments WHERE id = p_source_id;
  SELECT * INTO v_tgt FROM public.profiles_departments WHERE id = p_target_id;

  IF v_src.id IS NULL OR v_tgt.id IS NULL THEN
    RAISE EXCEPTION 'Department record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.core_is_active_admin(v_src.campus_id, 'profiles')
    AND public.core_is_active_admin(v_tgt.campus_id, 'profiles')
  ) THEN
    RAISE EXCEPTION 'Not authorized for both campuses.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles_profiles
     SET department_id = p_target_id, updated_at = now()
   WHERE department_id = p_source_id;
  GET DIAGNOSTICS v_moved = ROW_COUNT;

  UPDATE public.profiles_departments
     SET merged_into_id = p_target_id,
         review_status = 'reviewed'
   WHERE id = p_source_id;

  UPDATE public.profiles_departments
     SET review_status = 'reviewed'
   WHERE id = p_target_id;

  PERFORM public.core_write_audit_log(
    'merge_department',
    'profiles',
    'profiles_departments',
    p_source_id::text,
    v_src.campus_id,
    jsonb_build_object('source_name', v_src.name, 'merged_into_id', NULL),
    jsonb_build_object('target_id', p_target_id, 'target_name', v_tgt.name, 'profiles_updated', v_moved),
    true,
    NULL
  );

  RETURN v_moved;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_merge_faculties(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.profiles_merge_departments(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profiles_merge_faculties(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_merge_departments(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles_faculties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles_saved ENABLE ROW LEVEL SECURITY;

-- profiles_profiles: strictly OWN row only (others use profiles_public_directory
-- view, admins use profiles_admin_list_member_summary, moderators use the
-- logged profiles_moderator_view_private RPC).
CREATE POLICY "profiles_read_own"
  ON public.profiles_profiles FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

CREATE POLICY "profiles_insert_own"
  ON public.profiles_profiles FOR INSERT
  TO authenticated
  WITH CHECK (user_id = public.core_current_user_id() AND is_deleted = false);

CREATE POLICY "profiles_update_own"
  ON public.profiles_profiles FOR UPDATE
  TO authenticated
  USING (user_id = public.core_current_user_id() AND is_deleted = false)
  WITH CHECK (user_id = public.core_current_user_id() AND is_deleted = false);

-- profiles_faculties: everyone reads active unmerged names; students add new
-- as 'unreviewed'; scoped admins/moderators rename or soft-hide.
CREATE POLICY "profiles_faculties_read_active"
  ON public.profiles_faculties FOR SELECT
  TO anon, authenticated
  USING (
    (removed_at IS NULL AND merged_into_id IS NULL)
    OR public.core_is_active_admin(campus_id, 'profiles')
  );

CREATE POLICY "profiles_faculties_student_insert"
  ON public.profiles_faculties FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = public.core_current_user_id()
    AND review_status = 'unreviewed'
    AND merged_into_id IS NULL
    AND removed_at IS NULL
  );

CREATE POLICY "profiles_faculties_admin_update"
  ON public.profiles_faculties FOR UPDATE
  TO authenticated
  USING (public.core_is_active_admin(campus_id, 'profiles'))
  WITH CHECK (public.core_is_active_admin(campus_id, 'profiles'));

-- profiles_departments: same rules as faculties.
CREATE POLICY "profiles_departments_read_active"
  ON public.profiles_departments FOR SELECT
  TO anon, authenticated
  USING (
    (removed_at IS NULL AND merged_into_id IS NULL)
    OR public.core_is_active_admin(campus_id, 'profiles')
  );

CREATE POLICY "profiles_departments_student_insert"
  ON public.profiles_departments FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = public.core_current_user_id()
    AND review_status = 'unreviewed'
    AND merged_into_id IS NULL
    AND removed_at IS NULL
  );

CREATE POLICY "profiles_departments_admin_update"
  ON public.profiles_departments FOR UPDATE
  TO authenticated
  USING (public.core_is_active_admin(campus_id, 'profiles'))
  WITH CHECK (public.core_is_active_admin(campus_id, 'profiles'));

-- profiles_saved: strictly own saved items only.
CREATE POLICY "profiles_saved_read_own"
  ON public.profiles_saved FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

CREATE POLICY "profiles_saved_insert_own"
  ON public.profiles_saved FOR INSERT
  TO authenticated
  WITH CHECK (user_id = public.core_current_user_id());

CREATE POLICY "profiles_saved_delete_own"
  ON public.profiles_saved FOR DELETE
  TO authenticated
  USING (user_id = public.core_current_user_id());

-- Block hard DELETE on profiles and name records (soft delete / anonymise only).
REVOKE DELETE ON public.profiles_profiles, public.profiles_faculties, public.profiles_departments
  FROM anon, authenticated;
