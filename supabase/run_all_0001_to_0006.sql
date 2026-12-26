-- ============================================================================
-- StudentPulse — Combined Migrations 0001 to 0006 (run ONCE in DEV SQL Editor)
-- Generated from supabase/migrations/0001_core_structure.sql .. 0006_admin_actions.sql
-- Includes non-recursive feed RLS helpers & moderation column protection trigger.
-- Never run tests against LIVE.
-- ============================================================================


-- >>> FILE: supabase\migrations\0001_core_structure.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 2: Core Structure Migration (0001_core_structure.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Portability note:
--   All tables, constraints, triggers, and RLS rules use standard PostgreSQL.
--   Only core_current_user_id() and the signup trigger reference Supabase's
--   auth schema, so moving to another Postgres host later is straightforward.
--
-- Security rules:
--   - RLS is enabled on EVERY core_* table (deny by default).
--   - Permissions are enforced in the database, never only in screens.
--   - All SECURITY DEFINER functions pin `SET search_path = ''` to prevent
--     search_path hijacking and use parameterized arguments only.
--   - core_audit_log is strictly append-only (no UPDATE or DELETE for anyone).
--   - No admin can permanently delete rows; soft-delete columns are standard.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Portability wrapper for the authenticated user ID
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.core_current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid();
$$;

REVOKE ALL ON FUNCTION public.core_current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.core_current_user_id() TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Campuses (stored as data, not hard-coded; multi-institution ready)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_campuses (
  id text PRIMARY KEY,
  institution_id text NOT NULL DEFAULT 'ebsu',
  label text NOT NULL,
  dot_color_hex text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  verification_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.core_campuses (id, institution_id, label, dot_color_hex, sort_order)
VALUES
  ('permsite', 'ebsu', 'Permsite', '#7F55C9', 1),
  ('ishieke',  'ebsu', 'Ishieke',  '#D85A30', 2),
  ('presco',   'ebsu', 'Presco',   '#C98A12', 3),
  ('cas',      'ebsu', 'CAS',      '#D4537E', 4)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. User roles + once-a-day active timestamp (for 500-student trigger)
--    Guests are simply users with no session (not stored in this table).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'student'
    CHECK (role IN ('student', 'admin', 'moderator')),
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Automatically assign every new sign-up the lowest privilege role ('student').
CREATE OR REPLACE FUNCTION public.core_handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.core_roles (user_id, role)
  VALUES (NEW.id, 'student')
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_core_role ON auth.users;
CREATE TRIGGER on_auth_user_created_core_role
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.core_handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. Admin scopes (campuses, modules, optional expiry, freeze flag, limits)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_admin_scopes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  campuses text[] NOT NULL DEFAULT '{}',
  modules text[] NOT NULL DEFAULT '{}',
  expires_at timestamptz,
  is_frozen boolean NOT NULL DEFAULT false,
  frozen_at timestamptz,
  frozen_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  daily_request_limit integer NOT NULL DEFAULT 3 CHECK (daily_request_limit >= 1 AND daily_request_limit <= 50),
  weekly_request_limit integer NOT NULL DEFAULT 20 CHECK (weekly_request_limit >= 1 AND weekly_request_limit <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. Module registry (on/off switch, settings, permission slot)
--    New modules added here appear on the moderator screen automatically.
--    Messages is registered and switched OFF in v1.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_modules (
  id text PRIMARY KEY,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  permission_slot text NOT NULL,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.core_modules (id, label, description, is_enabled, permission_slot, sort_order)
VALUES
  ('core',       'Core',       'Login, roles, scopes, module switches, audit log, soft-delete rules', true,  'core.manage',       1),
  ('profiles',   'Profiles',   'Profiles, home campus, faculty/department records, saved posts',      true,  'profiles.manage',   2),
  ('feed',       'Feed',       'Campus updates feed, posting, and Confirm/Dispute voting',            true,  'feed.moderate',     3),
  ('comments',   'Comments',   'Nested replies, poster hide, and comment reports',                    true,  'comments.moderate', 4),
  ('reports',    'Reports',    'Cross-module abuse reporting queue',                                  true,  'reports.moderate',  5),
  ('transport',  'Transport',  'Inter-campus fare board, polls, and fare complaints',                 true,  'transport.manage',  6),
  ('places',     'Places',     'Local directory, confirmations, and reviews',                         true,  'places.moderate',   7),
  ('complaints', 'Complaints', 'Fares and General complaints with +1 support and optional anonymity', true,  'complaints.moderate', 8),
  ('follow',     'Follow',     'Follows, For you feed, and in-app notifications',                     true,  'follow.manage',     9),
  ('admin',      'Admin',      'Scoped admin moderation console',                                     true,  'admin.access',      10),
  ('moderator',  'Moderator',  'Moderator governance console',                                        true,  'moderator.access',  11),
  ('messages',   'Messages',   'Reserved for future direct messaging (unbuilt in v1)',                false, 'messages.moderate', 12)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Temporary privilege requests & time-limited grants
--    - Never allows managing other admins or granting permanent roles.
--    - Default limits: 3/day and 20/week per admin (denied requests count).
--    - Approved expiry choices: 1 hour, 24 hours, or 7 days (168 hours).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_temp_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  privilege text NOT NULL
    CHECK (privilege NOT IN (
      'manage_admins',
      'grant_permanent_role',
      'freeze_admin',
      'rollback_actions',
      'purge_deleted'
    )),
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 5 AND 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'revoked')),
  duration_hours integer CHECK (duration_hours IN (1, 24, 168)),
  expires_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_core_temp_grants_admin_created
  ON public.core_temp_grants (admin_id, created_at DESC);

-- Enforce per-admin daily (default 3) and weekly (default 20) request limits
-- including denied requests. Runs inside the database so clients cannot bypass it.
CREATE OR REPLACE FUNCTION public.core_enforce_temp_grant_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_daily_limit integer := 3;
  v_weekly_limit integer := 20;
  v_daily_count integer := 0;
  v_weekly_count integer := 0;
BEGIN
  SELECT COALESCE(daily_request_limit, 3), COALESCE(weekly_request_limit, 20)
    INTO v_daily_limit, v_weekly_limit
    FROM public.core_admin_scopes
   WHERE user_id = NEW.admin_id;

  SELECT count(*) INTO v_daily_count
    FROM public.core_temp_grants
   WHERE admin_id = NEW.admin_id
     AND created_at >= (now() - interval '24 hours');

  IF v_daily_count >= v_daily_limit THEN
    RAISE EXCEPTION 'Daily temporary privilege request limit reached (% per 24 hours).', v_daily_limit
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_weekly_count
    FROM public.core_temp_grants
   WHERE admin_id = NEW.admin_id
     AND created_at >= (now() - interval '7 days');

  IF v_weekly_count >= v_weekly_limit THEN
    RAISE EXCEPTION 'Weekly temporary privilege request limit reached (% per 7 days).', v_weekly_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_core_temp_grants_limit ON public.core_temp_grants;
CREATE TRIGGER trg_core_temp_grants_limit
  BEFORE INSERT ON public.core_temp_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.core_enforce_temp_grant_limit();

-- ----------------------------------------------------------------------------
-- 6. Audit log (strictly append-only; moderator actions cannot be altered)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.core_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('student', 'admin', 'moderator', 'system')),
  action text NOT NULL CHECK (char_length(trim(action)) BETWEEN 2 AND 120),
  target_module text NOT NULL,
  target_table text,
  target_id text,
  campus_id text REFERENCES public.core_campuses(id) ON DELETE SET NULL,
  before_state jsonb,
  after_state jsonb,
  is_reversible boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_core_audit_log_created
  ON public.core_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_audit_log_actor
  ON public.core_audit_log (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_audit_log_campus
  ON public.core_audit_log (campus_id, created_at DESC);

-- Hard block on editing or deleting audit log entries for ALL roles.
CREATE OR REPLACE FUNCTION public.core_audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'core_audit_log is append-only and cannot be modified or deleted.'
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_core_audit_log_no_update ON public.core_audit_log;
CREATE TRIGGER trg_core_audit_log_no_update
  BEFORE UPDATE ON public.core_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.core_audit_log_immutable();

DROP TRIGGER IF EXISTS trg_core_audit_log_no_delete ON public.core_audit_log;
CREATE TRIGGER trg_core_audit_log_no_delete
  BEFORE DELETE ON public.core_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.core_audit_log_immutable();

-- ----------------------------------------------------------------------------
-- 7. Role & scope helper functions (used by RLS in Core and future modules)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.core_get_role(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.core_roles WHERE user_id = p_user_id),
    'student'
  );
$$;

CREATE OR REPLACE FUNCTION public.core_is_moderator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.core_current_user_id() IS NULL THEN false
    ELSE public.core_get_role(public.core_current_user_id()) = 'moderator'
  END;
$$;

CREATE OR REPLACE FUNCTION public.core_is_active_admin(
  p_campus_id text DEFAULT NULL,
  p_module_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.core_current_user_id() IS NULL THEN false
    WHEN public.core_is_moderator() THEN true
    ELSE EXISTS (
      SELECT 1
        FROM public.core_roles r
        JOIN public.core_admin_scopes s ON s.user_id = r.user_id
       WHERE r.user_id = public.core_current_user_id()
         AND r.role = 'admin'
         AND s.is_frozen = false
         AND (s.expires_at IS NULL OR s.expires_at > now())
         AND (p_campus_id IS NULL OR p_campus_id = ANY(s.campuses))
         AND (p_module_id IS NULL OR p_module_id = ANY(s.modules))
    )
  END;
$$;

-- Update last_active_at at most once per 24 hours (logged-in users only).
CREATE OR REPLACE FUNCTION public.core_touch_last_active()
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
    RETURN false;
  END IF;

  INSERT INTO public.core_roles (user_id, role, last_active_at, updated_at)
  VALUES (v_uid, 'student', now(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET last_active_at = now(),
        updated_at = now()
    WHERE public.core_roles.last_active_at IS NULL
       OR public.core_roles.last_active_at < (now() - interval '24 hours');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- Controlled parameterized helper for writing audit entries from server/admin RPCs.
CREATE OR REPLACE FUNCTION public.core_write_audit_log(
  p_action text,
  p_target_module text,
  p_target_table text DEFAULT NULL,
  p_target_id text DEFAULT NULL,
  p_campus_id text DEFAULT NULL,
  p_before_state jsonb DEFAULT NULL,
  p_after_state jsonb DEFAULT NULL,
  p_is_reversible boolean DEFAULT true,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_role text;
  v_log_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to write audit log.'
      USING ERRCODE = '42501';
  END IF;

  v_role := public.core_get_role(v_uid);
  IF v_role NOT IN ('admin', 'moderator') THEN
    RAISE EXCEPTION 'Only admins and moderators can write audit log entries.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.core_audit_log (
    actor_id,
    actor_role,
    action,
    target_module,
    target_table,
    target_id,
    campus_id,
    before_state,
    after_state,
    is_reversible,
    note
  )
  VALUES (
    v_uid,
    v_role,
    trim(p_action),
    trim(p_target_module),
    p_target_table,
    p_target_id,
    p_campus_id,
    p_before_state,
    p_after_state,
    p_is_reversible,
    p_note
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

-- Lock down function execution permissions (least privilege).
REVOKE ALL ON FUNCTION public.core_get_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.core_is_moderator() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.core_is_active_admin(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.core_touch_last_active() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.core_write_audit_log(text, text, text, text, text, jsonb, jsonb, boolean, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.core_is_moderator() TO authenticated;
GRANT EXECUTE ON FUNCTION public.core_is_active_admin(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.core_touch_last_active() TO authenticated;
GRANT EXECUTE ON FUNCTION public.core_write_audit_log(text, text, text, text, text, jsonb, jsonb, boolean, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) â€” enforced inside the database
-- ----------------------------------------------------------------------------
ALTER TABLE public.core_campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_admin_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_temp_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_audit_log ENABLE ROW LEVEL SECURITY;

-- core_campuses: everyone can read active campuses; only moderators edit.
CREATE POLICY "core_campuses_read_active"
  ON public.core_campuses FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.core_is_moderator());

CREATE POLICY "core_campuses_moderator_insert"
  ON public.core_campuses FOR INSERT
  TO authenticated
  WITH CHECK (public.core_is_moderator());

CREATE POLICY "core_campuses_moderator_update"
  ON public.core_campuses FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- core_roles: users read their own role; moderators read/update roles.
-- Nobody can self-promote to admin or moderator.
CREATE POLICY "core_roles_read_own_or_mod"
  ON public.core_roles FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id() OR public.core_is_moderator());

CREATE POLICY "core_roles_moderator_update"
  ON public.core_roles FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- core_admin_scopes: admins see ONLY their own scope; moderators manage all.
CREATE POLICY "core_admin_scopes_read_own_or_mod"
  ON public.core_admin_scopes FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id() OR public.core_is_moderator());

CREATE POLICY "core_admin_scopes_moderator_insert"
  ON public.core_admin_scopes FOR INSERT
  TO authenticated
  WITH CHECK (public.core_is_moderator());

CREATE POLICY "core_admin_scopes_moderator_update"
  ON public.core_admin_scopes FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- core_modules: everyone can read module switches (so UI knows what is ON);
-- only moderators can toggle switches or edit settings.
CREATE POLICY "core_modules_read_all"
  ON public.core_modules FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "core_modules_moderator_insert"
  ON public.core_modules FOR INSERT
  TO authenticated
  WITH CHECK (public.core_is_moderator());

CREATE POLICY "core_modules_moderator_update"
  ON public.core_modules FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- core_temp_grants: active admins see own requests & create pending ones;
-- moderators see all and approve/deny/revoke.
CREATE POLICY "core_temp_grants_read_own_or_mod"
  ON public.core_temp_grants FOR SELECT
  TO authenticated
  USING (admin_id = public.core_current_user_id() OR public.core_is_moderator());

CREATE POLICY "core_temp_grants_admin_insert"
  ON public.core_temp_grants FOR INSERT
  TO authenticated
  WITH CHECK (
    admin_id = public.core_current_user_id()
    AND status = 'pending'
    AND public.core_is_active_admin(NULL, NULL)
    AND NOT public.core_is_moderator()
  );

CREATE POLICY "core_temp_grants_moderator_update"
  ON public.core_temp_grants FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

-- core_audit_log: moderator-only read; writes go through core_write_audit_log();
-- NO UPDATE or DELETE policies for anyone (reinforced by triggers above).
CREATE POLICY "core_audit_log_moderator_read"
  ON public.core_audit_log FOR SELECT
  TO authenticated
  USING (public.core_is_moderator());

-- Remove unnecessary table-level DELETE grants so hard deletes are blocked by default.
REVOKE DELETE ON public.core_campuses, public.core_roles, public.core_admin_scopes,
  public.core_modules, public.core_temp_grants, public.core_audit_log
  FROM anon, authenticated;


-- >>> FILE: supabase\migrations\0002_profiles.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 3: Profiles Module Migration (0002_profiles.sql)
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
-- 6. Admin-safe view (display name, campus, faculty, dept, level â€” NO matric/email)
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


-- >>> FILE: supabase\migrations\0003_feed.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 4: Feed Module Migration (0003_feed.sql)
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

  -- Optional "Where" (where it happens â€” separate from "For:" audience)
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

  -- Audience ("For:" row â€” who the post is for)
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


-- >>> FILE: supabase\migrations\0004_comments_reports.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 5: Comments & Reports Migration (0004_comments_reports.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0002_profiles.sql, 0003_feed.sql
--
-- Security rules:
--   - RLS enabled on comments_comments and reports_reports (deny by default).
--   - Poster can HIDE comments on their own post (hidden_by_poster = true),
--     NEVER delete them.
--   - Comment author can soft-delete ONLY their own comment.
--   - Guests and students can read active comments AND reveal poster-hidden
--     comments via "show hidden (n)".
--   - Reports are unique per (reporter_id, target_type, target_id).
--   - 3+ reports from 3 distinct accounts automatically hide the post or
--     comment (is_hidden_by_reports = true) until an admin reviews it.
--   - Hard DELETE is revoked for anon and authenticated.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. comments_comments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comments_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.comments_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),

  -- Poster can hide comments on their post (never delete).
  hidden_by_poster boolean NOT NULL DEFAULT false,
  hidden_by_poster_at timestamptz,

  -- Reports & auto-hide (3 distinct reporters hides until admin review).
  report_count integer NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  is_hidden_by_reports boolean NOT NULL DEFAULT false,

  -- Soft-delete metadata
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comments_post_created
  ON public.comments_comments (post_id, created_at ASC)
  WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_comments_parent
  ON public.comments_comments (parent_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 2. reports_reports (cross-module abuse report intake)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (
    target_type IN ('post', 'comment', 'place', 'review', 'complaint')
  ),
  target_id text NOT NULL CHECK (char_length(trim(target_id)) BETWEEN 1 AND 120),
  campus_id text REFERENCES public.core_campuses(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (
    reason IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other')
  ),
  note text CHECK (note IS NULL OR char_length(trim(note)) <= 300),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'kept', 'hidden')),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_target
  ON public.reports_reports (target_type, target_id);

-- ----------------------------------------------------------------------------
-- 3. Parameterized RPCs for comment hide (by poster) and delete (by author)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comments_toggle_hide_by_poster(
  p_comment_id uuid,
  p_hidden boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_post_author uuid;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  SELECT p.author_id INTO v_post_author
    FROM public.comments_comments c
    JOIN public.feed_posts p ON p.id = c.post_id
   WHERE c.id = p_comment_id
     AND c.removed_at IS NULL;

  IF v_post_author IS NULL OR v_post_author <> v_uid THEN
    RAISE EXCEPTION 'Only the post author can hide or unhide comments on their post.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.comments_comments
     SET hidden_by_poster = p_hidden,
         hidden_by_poster_at = CASE WHEN p_hidden THEN now() ELSE NULL END,
         updated_at = now()
   WHERE id = p_comment_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.comments_delete_own(p_comment_id uuid)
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

  UPDATE public.comments_comments
     SET removed_at = now(),
         removed_by = v_uid,
         removed_reason = 'Author deleted',
         removal_source = 'author_delete',
         updated_at = now()
   WHERE id = p_comment_id
     AND author_id = v_uid
     AND removed_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPC: submit report + auto-hide at 3 distinct accounts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reports_submit(
  p_target_type text,
  p_target_id text,
  p_reason text,
  p_campus_id text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_count integer := 0;
  v_auto_hidden boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report content.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.reports_reports (
    reporter_id,
    target_type,
    target_id,
    campus_id,
    reason,
    note
  )
  VALUES (
    v_uid,
    p_target_type,
    trim(p_target_id),
    NULLIF(trim(COALESCE(p_campus_id, '')), ''),
    p_reason,
    NULLIF(trim(COALESCE(p_note, '')), '')
  )
  ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING;

  SELECT count(DISTINCT reporter_id) INTO v_count
    FROM public.reports_reports
   WHERE target_type = p_target_type
     AND target_id = trim(p_target_id)
     AND status = 'open';

  IF p_target_type = 'post' THEN
    UPDATE public.feed_posts
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = trim(p_target_id);
    v_auto_hidden := (v_count >= 3);
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.comments_comments
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = trim(p_target_id);
    v_auto_hidden := (v_count >= 3);
  END IF;

  RETURN jsonb_build_object(
    'report_count', v_count,
    'auto_hidden', v_auto_hidden
  );
END;
$$;

REVOKE ALL ON FUNCTION public.comments_toggle_hide_by_poster(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.comments_delete_own(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reports_submit(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.comments_toggle_hide_by_poster(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.comments_delete_own(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.comments_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports_reports ENABLE ROW LEVEL SECURITY;

-- comments_comments: everyone reads non-removed, non-report-hidden comments
-- (poster-hidden comments remain readable so "show hidden (n)" works for guests).
CREATE POLICY "comments_read_policy"
  ON public.comments_comments FOR SELECT
  TO anon, authenticated
  USING (
    (removed_at IS NULL AND is_hidden_by_reports = false)
    OR author_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'comments')
  );

CREATE POLICY "comments_insert_own"
  ON public.comments_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = public.core_current_user_id()
    AND hidden_by_poster = false
    AND removed_at IS NULL
    AND is_hidden_by_reports = false
  );

-- reports_reports: students can read ONLY their own submitted reports;
-- admins/moderators read in scope via Step 6 Admin module.
CREATE POLICY "reports_read_own_or_admin"
  ON public.reports_reports FOR SELECT
  TO authenticated
  USING (
    reporter_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  );

CREATE POLICY "reports_insert_own"
  ON public.reports_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = public.core_current_user_id()
    AND status = 'open'
  );

CREATE POLICY "reports_admin_update"
  ON public.reports_reports FOR UPDATE
  TO authenticated
  USING (
    public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  )
  WITH CHECK (
    public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  );

-- Block hard DELETE for anon and authenticated.
REVOKE DELETE ON public.comments_comments, public.reports_reports
  FROM anon, authenticated;


-- >>> FILE: supabase\migrations\0005_feed_votes.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 5b: Confirm & Dispute on Notice Posts (0005_feed_votes.sql)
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
-- 2. Vote counts view (safe aggregate â€” never exposes who voted what)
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


-- >>> FILE: supabase\migrations\0006_admin_actions.sql <<<

-- ============================================================================
-- StudentPulse â€” Step 6: Minimal Admin RPCs (0006_admin_actions.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0005_feed_votes.sql
--
-- Rules (StudentPulseDes.md Part 4, Step 6):
--   - Admin owns NO tables directly. All actions go through core_audit_log
--     and module tables via strictly scoped, parameterized SECURITY DEFINER RPCs.
--   - Admins can ONLY hide (soft-delete) or keep â€” NEVER permanently delete.
--   - Admins act ONLY inside their assigned campuses and modules.
--   - Moderators act across all campuses and modules.
--   - Every action writes an immutable entry to core_audit_log with before
--     and after state.
--   - No freeze, rollback, or temporary-privilege controls here (Step 8).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. List open abuse reports inside caller's scope (posts & comments)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_open_reports()
RETURNS TABLE (
  report_id uuid,
  target_type text,
  target_id text,
  campus_id text,
  reason text,
  note text,
  reporter_count integer,
  preview_text text,
  is_auto_hidden boolean,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    r.id AS report_id,
    r.target_type,
    r.target_id,
    r.campus_id,
    r.reason,
    r.note,
    (
      SELECT count(DISTINCT r2.reporter_id)::integer
        FROM public.reports_reports r2
       WHERE r2.target_type = r.target_type
         AND r2.target_id = r.target_id
         AND r2.status = 'open'
    ) AS reporter_count,
    CASE
      WHEN r.target_type = 'post' THEN (
        SELECT left(p.body, 140)
          FROM public.feed_posts p
         WHERE p.id::text = r.target_id
      )
      WHEN r.target_type = 'comment' THEN (
        SELECT left(c.body, 140)
          FROM public.comments_comments c
         WHERE c.id::text = r.target_id
      )
      ELSE NULL
    END AS preview_text,
    CASE
      WHEN r.target_type = 'post' THEN COALESCE((
        SELECT p.is_hidden_by_reports
          FROM public.feed_posts p
         WHERE p.id::text = r.target_id
      ), false)
      WHEN r.target_type = 'comment' THEN COALESCE((
        SELECT c.is_hidden_by_reports
          FROM public.comments_comments c
         WHERE c.id::text = r.target_id
      ), false)
      ELSE false
    END AS is_auto_hidden,
    r.created_at
  FROM public.reports_reports r
  WHERE r.status = 'open'
    AND r.target_type IN ('post', 'comment')
    AND (
      public.core_is_moderator()
      OR (
        r.campus_id IS NOT NULL
        AND public.core_is_active_admin(r.campus_id, 'reports')
      )
      OR (
        r.campus_id IS NULL
        AND public.core_is_active_admin(NULL, 'reports')
      )
    )
  ORDER BY r.created_at DESC;
$$;

-- ----------------------------------------------------------------------------
-- 2. Resolve an abuse report or hide/keep a post/comment (soft delete only!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resolve_report(
  p_report_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_role text;
  v_report public.reports_reports%ROWTYPE;
  v_before jsonb;
  v_after jsonb;
  v_source text;
  v_hide_reason text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'keep') THEN
    RAISE EXCEPTION 'Decision must be hide or keep.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_report
    FROM public.reports_reports
   WHERE id = p_report_id;

  IF v_report.id IS NULL THEN
    RAISE EXCEPTION 'Report not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.core_is_moderator()
    OR (
      v_report.campus_id IS NOT NULL
      AND public.core_is_active_admin(v_report.campus_id, 'reports')
    )
    OR (
      v_report.campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized for this report''s campus or module.'
      USING ERRCODE = '42501';
  END IF;

  v_role := public.core_get_role(v_uid);
  v_source := CASE WHEN v_role = 'moderator' THEN 'moderator_hide' ELSE 'admin_hide' END;

  IF p_decision = 'hide' THEN
    v_hide_reason := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), v_report.reason);
    IF v_hide_reason NOT IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other') THEN
      RAISE EXCEPTION 'Pick a valid hide reason.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_report.target_type = 'post' THEN
    SELECT jsonb_build_object(
      'removed_at', p.removed_at,
      'is_hidden_by_reports', p.is_hidden_by_reports,
      'removed_reason', p.removed_reason
    ) INTO v_before
      FROM public.feed_posts p
     WHERE p.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.feed_posts
         SET removed_at = now(),
             removed_by = v_uid,
             removed_reason = v_hide_reason,
             removal_source = v_source,
             is_hidden_by_reports = false,
             updated_at = now()
       WHERE id::text = v_report.target_id;
    ELSE
      UPDATE public.feed_posts
         SET is_hidden_by_reports = false,
             updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', p.removed_at,
      'is_hidden_by_reports', p.is_hidden_by_reports,
      'removed_reason', p.removed_reason,
      'decision', p_decision
    ) INTO v_after
      FROM public.feed_posts p
     WHERE p.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'comment' THEN
    SELECT jsonb_build_object(
      'removed_at', c.removed_at,
      'is_hidden_by_reports', c.is_hidden_by_reports,
      'removed_reason', c.removed_reason
    ) INTO v_before
      FROM public.comments_comments c
     WHERE c.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.comments_comments
         SET removed_at = now(),
             removed_by = v_uid,
             removed_reason = v_hide_reason,
             removal_source = v_source,
             is_hidden_by_reports = false,
             updated_at = now()
       WHERE id::text = v_report.target_id;
    ELSE
      UPDATE public.comments_comments
         SET is_hidden_by_reports = false,
             updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', c.removed_at,
      'is_hidden_by_reports', c.is_hidden_by_reports,
      'removed_reason', c.removed_reason,
      'decision', p_decision
    ) INTO v_after
      FROM public.comments_comments c
     WHERE c.id::text = v_report.target_id;
  ELSE
    RAISE EXCEPTION 'Target type not supported in Step 6.' USING ERRCODE = '22023';
  END IF;

  -- Close all open reports for this target together.
  UPDATE public.reports_reports
     SET status = CASE WHEN p_decision = 'hide' THEN 'hidden' ELSE 'kept' END,
         resolved_by = v_uid,
         resolved_at = now()
   WHERE target_type = v_report.target_type
     AND target_id = v_report.target_id
     AND status = 'open';

  PERFORM public.core_write_audit_log(
    CASE WHEN p_decision = 'hide' THEN 'hide_' || v_report.target_type ELSE 'keep_' || v_report.target_type END,
    'reports',
    CASE WHEN v_report.target_type = 'post' THEN 'feed_posts' ELSE 'comments_comments' END,
    v_report.target_id,
    v_report.campus_id,
    v_before,
    v_after,
    true,
    v_hide_reason
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Hide a disputed notice directly (soft-delete + audit log)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_hide_disputed_notice(
  p_post_id uuid,
  p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_role text;
  v_post public.feed_posts%ROWTYPE;
  v_reason text := trim(COALESCE(p_reason, ''));
  v_campus text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF v_reason NOT IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other') THEN
    RAISE EXCEPTION 'Pick a valid hide reason.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_post FROM public.feed_posts WHERE id = p_post_id;
  IF v_post.id IS NULL THEN
    RAISE EXCEPTION 'Notice not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT a.campus_id INTO v_campus
    FROM public.feed_post_audiences a
   WHERE a.post_id = v_post.id
   LIMIT 1;
  v_campus := COALESCE(v_campus, v_post.where_campus_id);

  IF NOT (
    public.core_is_moderator()
    OR (
      public.core_is_active_admin(NULL, 'feed')
      AND (
        v_post.is_all_campuses = true
        OR EXISTS (
          SELECT 1
            FROM public.feed_post_audiences a
           WHERE a.post_id = v_post.id
             AND public.core_is_active_admin(a.campus_id, 'feed')
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to hide this notice.' USING ERRCODE = '42501';
  END IF;

  v_role := public.core_get_role(v_uid);
  v_before := jsonb_build_object(
    'removed_at', v_post.removed_at,
    'removed_reason', v_post.removed_reason
  );

  UPDATE public.feed_posts
     SET removed_at = now(),
         removed_by = v_uid,
         removed_reason = v_reason,
         removal_source = CASE WHEN v_role = 'moderator' THEN 'moderator_hide' ELSE 'admin_hide' END,
         updated_at = now()
   WHERE id = p_post_id;

  v_after := jsonb_build_object(
    'removed_at', now(),
    'removed_reason', v_reason
  );

  PERFORM public.core_write_audit_log(
    'hide_disputed_notice',
    'feed',
    'feed_posts',
    p_post_id::text,
    v_campus,
    v_before,
    v_after,
    true,
    v_reason
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Rename faculty or department on admin's own campuses (audited!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_rename_faculty(
  p_faculty_id uuid,
  p_new_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.profiles_faculties%ROWTYPE;
  v_clean text := trim(regexp_replace(COALESCE(p_new_name, ''), '\s+', ' ', 'g'));
BEGIN
  IF char_length(v_clean) < 2 OR char_length(v_clean) > 120 THEN
    RAISE EXCEPTION 'Name must be between 2 and 120 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rec FROM public.profiles_faculties WHERE id = p_faculty_id;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'Faculty not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_rec.campus_id, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles_faculties
     SET name = v_clean,
         review_status = 'reviewed'
   WHERE id = p_faculty_id;

  PERFORM public.core_write_audit_log(
    'rename_faculty',
    'profiles',
    'profiles_faculties',
    p_faculty_id::text,
    v_rec.campus_id,
    jsonb_build_object('name', v_rec.name, 'review_status', v_rec.review_status),
    jsonb_build_object('name', v_clean, 'review_status', 'reviewed'),
    true,
    NULL
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_rename_department(
  p_department_id uuid,
  p_new_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.profiles_departments%ROWTYPE;
  v_clean text := trim(regexp_replace(COALESCE(p_new_name, ''), '\s+', ' ', 'g'));
BEGIN
  IF char_length(v_clean) < 2 OR char_length(v_clean) > 120 THEN
    RAISE EXCEPTION 'Name must be between 2 and 120 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rec FROM public.profiles_departments WHERE id = p_department_id;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_rec.campus_id, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles_departments
     SET name = v_clean,
         review_status = 'reviewed'
   WHERE id = p_department_id;

  PERFORM public.core_write_audit_log(
    'rename_department',
    'profiles',
    'profiles_departments',
    p_department_id::text,
    v_rec.campus_id,
    jsonb_build_object('name', v_rec.name, 'review_status', v_rec.review_status),
    jsonb_build_object('name', v_clean, 'review_status', 'reviewed'),
    true,
    NULL
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_open_reports() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_resolve_report(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_hide_disputed_notice(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_rename_faculty(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_rename_department(uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.admin_list_open_reports() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_resolve_report(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_faculty(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_department(uuid, text) TO authenticated;

