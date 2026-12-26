-- ============================================================================
-- StudentPulse — Step 2: Core Structure Migration (0001_core_structure.sql)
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
-- 8. Row Level Security (RLS) — enforced inside the database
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
