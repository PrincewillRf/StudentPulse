-- ============================================================================
-- StudentPulse — Step 8: Moderator Screen RPCs (0009_moderator_actions.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0008_audit_fixes.sql
--
-- Rules (StudentPulseDes.md Part 4, Step 8):
--   - Every RPC is gated strictly by public.core_is_moderator().
--   - Admins and students NEVER have access to these controls.
--   - Moderator actions are recorded in the strictly append-only core_audit_log
--     with before/after state. Undo creates a NEW audit entry; existing log
--     rows are NEVER edited or deleted.
--   - Temporary privileges NEVER include manage_admins, grant_permanent_role,
--     freeze_admin, rollback_actions, or purge_deleted.
--   - Permanent purge is moderator-only and ONLY deletes soft-deleted content
--     older than 30 days after explicit confirmation ('PURGE').
--   - All SECURITY DEFINER functions pin `SET search_path = ''` and use
--     parameterized inputs only (zero dynamic SQL).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Modules: toggle ON/OFF and update settings JSON
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_toggle_module(
  p_module_id text,
  p_is_enabled boolean,
  p_settings jsonb DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_mod public.core_modules%ROWTYPE;
  v_next_settings jsonb;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_mod FROM public.core_modules WHERE id = trim(p_module_id);
  IF v_mod.id IS NULL THEN
    RAISE EXCEPTION 'Module not found.' USING ERRCODE = 'P0002';
  END IF;

  v_next_settings := COALESCE(p_settings, v_mod.settings);
  IF jsonb_typeof(v_next_settings) <> 'object' THEN
    RAISE EXCEPTION 'Module settings must be a JSON object.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.core_modules
     SET is_enabled = p_is_enabled,
         settings = v_next_settings,
         updated_at = now(),
         updated_by = v_uid
   WHERE id = v_mod.id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_is_enabled THEN 'enable_module' ELSE 'disable_module' END,
    'moderator',
    'core_modules',
    v_mod.id,
    NULL,
    jsonb_build_object('is_enabled', v_mod.is_enabled, 'settings', v_mod.settings),
    jsonb_build_object('is_enabled', p_is_enabled, 'settings', v_next_settings),
    true,
    NULL
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Admin management: lookup by email, list admins, set scope, remove, freeze
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_lookup_user_id_by_email(
  p_email text
)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  current_role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean text := lower(trim(COALESCE(p_email, '')));
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean) < 3 OR position('@' IN v_clean) = 0 THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  PERFORM public.core_write_audit_log(
    'lookup_user_by_email',
    'moderator',
    'auth.users',
    v_clean,
    NULL,
    NULL,
    jsonb_build_object('reason', 'admin_assignment_lookup'),
    false,
    'Looked up user account for admin management'
  );

  RETURN QUERY
  SELECT
    u.id AS user_id,
    u.email::text AS email,
    COALESCE(p.display_name, 'Student') AS display_name,
    COALESCE(r.role, 'student') AS current_role
  FROM auth.users u
  LEFT JOIN public.profiles_profiles p ON p.user_id = u.id
  LEFT JOIN public.core_roles r ON r.user_id = u.id
  WHERE lower(u.email) = v_clean
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.moderator_list_admins()
RETURNS TABLE (
  user_id uuid,
  display_name text,
  role text,
  campuses text[],
  modules text[],
  expires_at timestamptz,
  is_frozen boolean,
  frozen_at timestamptz,
  daily_request_limit integer,
  weekly_request_limit integer,
  requests_last_24h integer,
  requests_last_7d integer,
  last_active_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    r.user_id,
    COALESCE(p.display_name, 'Account') AS display_name,
    r.role,
    COALESCE(s.campuses, '{}'::text[]) AS campuses,
    COALESCE(s.modules, '{}'::text[]) AS modules,
    s.expires_at,
    COALESCE(s.is_frozen, false) AS is_frozen,
    s.frozen_at,
    COALESCE(s.daily_request_limit, 3) AS daily_request_limit,
    COALESCE(s.weekly_request_limit, 20) AS weekly_request_limit,
    (
      SELECT count(*)::integer
        FROM public.core_temp_grants g
       WHERE g.admin_id = r.user_id
         AND g.created_at >= (now() - interval '24 hours')
    ) AS requests_last_24h,
    (
      SELECT count(*)::integer
        FROM public.core_temp_grants g
       WHERE g.admin_id = r.user_id
         AND g.created_at >= (now() - interval '7 days')
    ) AS requests_last_7d,
    r.last_active_at
  FROM public.core_roles r
  LEFT JOIN public.profiles_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.core_admin_scopes s ON s.user_id = r.user_id
  WHERE public.core_is_moderator()
    AND r.role IN ('admin', 'moderator')
  ORDER BY
    CASE WHEN r.role = 'moderator' THEN 0 ELSE 1 END,
    COALESCE(p.display_name, '') ASC;
$$;

CREATE OR REPLACE FUNCTION public.moderator_set_admin_scope(
  p_user_id uuid,
  p_campuses text[],
  p_modules text[],
  p_expires_at timestamptz DEFAULT NULL,
  p_daily_limit integer DEFAULT 3,
  p_weekly_limit integer DEFAULT 20
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old_role text;
  v_old_scope public.core_admin_scopes%ROWTYPE;
  v_campuses text[] := COALESCE(p_campuses, '{}'::text[]);
  v_modules text[] := COALESCE(p_modules, '{}'::text[]);
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF p_daily_limit < 1 OR p_daily_limit > 50 THEN
    RAISE EXCEPTION 'Daily limit must be between 1 and 50.' USING ERRCODE = '22023';
  END IF;

  IF p_weekly_limit < 1 OR p_weekly_limit > 200 THEN
    RAISE EXCEPTION 'Weekly limit must be between 1 and 200.' USING ERRCODE = '22023';
  END IF;

  SELECT role INTO v_old_role FROM public.core_roles WHERE user_id = p_user_id;
  IF v_old_role = 'moderator' THEN
    RAISE EXCEPTION 'Cannot downgrade or scope a moderator account here.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'User account not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_old_scope FROM public.core_admin_scopes WHERE user_id = p_user_id;

  INSERT INTO public.core_roles (user_id, role, updated_at)
  VALUES (p_user_id, 'admin', now())
  ON CONFLICT (user_id) DO UPDATE
    SET role = 'admin',
        updated_at = now();

  INSERT INTO public.core_admin_scopes (
    user_id, campuses, modules, expires_at,
    daily_request_limit, weekly_request_limit, updated_at
  )
  VALUES (
    p_user_id, v_campuses, v_modules, p_expires_at,
    p_daily_limit, p_weekly_limit, now()
  )
  ON CONFLICT (user_id) DO UPDATE
    SET campuses = EXCLUDED.campuses,
        modules = EXCLUDED.modules,
        expires_at = EXCLUDED.expires_at,
        daily_request_limit = EXCLUDED.daily_request_limit,
        weekly_request_limit = EXCLUDED.weekly_request_limit,
        updated_at = now();

  PERFORM public.core_write_audit_log(
    CASE WHEN v_old_role = 'admin' THEN 'update_admin_scope' ELSE 'grant_admin_role' END,
    'moderator',
    'core_admin_scopes',
    p_user_id::text,
    NULL,
    jsonb_build_object(
      'role', COALESCE(v_old_role, 'student'),
      'campuses', v_old_scope.campuses,
      'modules', v_old_scope.modules,
      'expires_at', v_old_scope.expires_at,
      'daily_request_limit', v_old_scope.daily_request_limit,
      'weekly_request_limit', v_old_scope.weekly_request_limit
    ),
    jsonb_build_object(
      'role', 'admin',
      'campuses', v_campuses,
      'modules', v_modules,
      'expires_at', p_expires_at,
      'daily_request_limit', p_daily_limit,
      'weekly_request_limit', p_weekly_limit
    ),
    false,
    NULL
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.moderator_remove_admin(
  p_user_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_old_role text;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'You cannot remove your own account here.' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_old_role FROM public.core_roles WHERE user_id = p_user_id;
  IF v_old_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admin accounts can be removed here.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.core_roles
     SET role = 'student',
         updated_at = now()
   WHERE user_id = p_user_id;

  UPDATE public.core_admin_scopes
     SET campuses = '{}'::text[],
         modules = '{}'::text[],
         is_frozen = true,
         frozen_at = now(),
         frozen_by = v_uid,
         updated_at = now()
   WHERE user_id = p_user_id;

  PERFORM public.core_write_audit_log(
    'remove_admin_role',
    'moderator',
    'core_roles',
    p_user_id::text,
    NULL,
    jsonb_build_object('role', 'admin'),
    jsonb_build_object('role', 'student'),
    false,
    NULLIF(trim(COALESCE(p_reason, '')), '')
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.moderator_set_admin_frozen(
  p_user_id uuid,
  p_is_frozen boolean,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_old_role text;
  v_old_frozen boolean := false;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'You cannot freeze your own account.' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_old_role FROM public.core_roles WHERE user_id = p_user_id;
  IF v_old_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admin accounts can be frozen or unfrozen here.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(is_frozen, false) INTO v_old_frozen
    FROM public.core_admin_scopes
   WHERE user_id = p_user_id;

  UPDATE public.core_admin_scopes
     SET is_frozen = p_is_frozen,
         frozen_at = CASE WHEN p_is_frozen THEN now() ELSE NULL END,
         frozen_by = CASE WHEN p_is_frozen THEN v_uid ELSE NULL END,
         updated_at = now()
   WHERE user_id = p_user_id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_is_frozen THEN 'freeze_admin' ELSE 'unfreeze_admin' END,
    'moderator',
    'core_admin_scopes',
    p_user_id::text,
    NULL,
    jsonb_build_object('is_frozen', v_old_frozen),
    jsonb_build_object('is_frozen', p_is_frozen),
    false,
    NULLIF(trim(COALESCE(p_reason, '')), '')
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Temporary privilege requests & active grants
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_list_temp_grants()
RETURNS TABLE (
  grant_id uuid,
  admin_id uuid,
  admin_name text,
  privilege text,
  reason text,
  status text,
  duration_hours integer,
  expires_at timestamptz,
  review_note text,
  created_at timestamptz,
  reviewed_at timestamptz,
  requests_last_24h integer,
  requests_last_7d integer,
  daily_limit integer,
  weekly_limit integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    g.id AS grant_id,
    g.admin_id,
    COALESCE(p.display_name, 'Admin') AS admin_name,
    g.privilege,
    g.reason,
    g.status,
    g.duration_hours,
    g.expires_at,
    g.review_note,
    g.created_at,
    g.reviewed_at,
    (
      SELECT count(*)::integer FROM public.core_temp_grants g2
       WHERE g2.admin_id = g.admin_id
         AND g2.created_at >= (now() - interval '24 hours')
    ) AS requests_last_24h,
    (
      SELECT count(*)::integer FROM public.core_temp_grants g2
       WHERE g2.admin_id = g.admin_id
         AND g2.created_at >= (now() - interval '7 days')
    ) AS requests_last_7d,
    COALESCE(s.daily_request_limit, 3) AS daily_limit,
    COALESCE(s.weekly_request_limit, 20) AS weekly_limit
  FROM public.core_temp_grants g
  LEFT JOIN public.profiles_profiles p ON p.user_id = g.admin_id
  LEFT JOIN public.core_admin_scopes s ON s.user_id = g.admin_id
  WHERE public.core_is_moderator()
  ORDER BY
    CASE WHEN g.status = 'pending' THEN 0 WHEN g.status = 'approved' THEN 1 ELSE 2 END,
    g.created_at DESC
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.moderator_review_temp_grant(
  p_grant_id uuid,
  p_decision text,
  p_duration_hours integer DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_grant public.core_temp_grants%ROWTYPE;
  v_expires timestamptz := NULL;
  v_clean_note text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'denied', 'revoked') THEN
    RAISE EXCEPTION 'Decision must be approved, denied, or revoked.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_grant FROM public.core_temp_grants WHERE id = p_grant_id;
  IF v_grant.id IS NULL THEN
    RAISE EXCEPTION 'Grant request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'approved' THEN
    IF p_duration_hours NOT IN (1, 24, 168) THEN
      RAISE EXCEPTION 'Approved duration must be 1, 24, or 168 hours.' USING ERRCODE = '22023';
    END IF;
    v_expires := now() + make_interval(hours => p_duration_hours);
  END IF;

  UPDATE public.core_temp_grants
     SET status = p_decision,
         duration_hours = CASE WHEN p_decision = 'approved' THEN p_duration_hours ELSE v_grant.duration_hours END,
         expires_at = CASE WHEN p_decision = 'approved' THEN v_expires ELSE v_grant.expires_at END,
         reviewed_by = v_uid,
         reviewed_at = now(),
         review_note = v_clean_note
   WHERE id = p_grant_id;

  PERFORM public.core_write_audit_log(
    'temp_grant_' || p_decision,
    'moderator',
    'core_temp_grants',
    p_grant_id::text,
    NULL,
    jsonb_build_object('status', v_grant.status, 'privilege', v_grant.privilege),
    jsonb_build_object('status', p_decision, 'duration_hours', p_duration_hours, 'expires_at', v_expires),
    false,
    v_clean_note
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Audit log viewer (15 at a time, filterable) + single-action undo
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_list_audit_log(
  p_limit integer DEFAULT 15,
  p_offset integer DEFAULT 0,
  p_actor_id uuid DEFAULT NULL,
  p_campus_id text DEFAULT NULL,
  p_since date DEFAULT NULL
)
RETURNS TABLE (
  log_id uuid,
  actor_id uuid,
  actor_name text,
  actor_role text,
  action text,
  target_module text,
  target_table text,
  target_id text,
  campus_id text,
  before_state jsonb,
  after_state jsonb,
  is_reversible boolean,
  note text,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    l.id AS log_id,
    l.actor_id,
    COALESCE(p.display_name, 'System') AS actor_name,
    l.actor_role,
    l.action,
    l.target_module,
    l.target_table,
    l.target_id,
    l.campus_id,
    l.before_state,
    l.after_state,
    l.is_reversible,
    l.note,
    l.created_at,
    count(*) OVER() AS total_count
  FROM public.core_audit_log l
  LEFT JOIN public.profiles_profiles p ON p.user_id = l.actor_id
  WHERE public.core_is_moderator()
    AND (p_actor_id IS NULL OR l.actor_id = p_actor_id)
    AND (NULLIF(trim(COALESCE(p_campus_id, '')), '') IS NULL OR l.campus_id = trim(p_campus_id))
    AND (p_since IS NULL OR l.created_at >= p_since::timestamptz)
  ORDER BY l.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 15), 1), 50)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$$;

CREATE OR REPLACE FUNCTION public.moderator_undo_audit_action(
  p_log_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_log public.core_audit_log%ROWTYPE;
  v_applied boolean := false;
  v_note text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_log FROM public.core_audit_log WHERE id = p_log_id;
  IF v_log.id IS NULL THEN
    RAISE EXCEPTION 'Audit entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_log.is_reversible OR v_log.before_state IS NULL THEN
    RAISE EXCEPTION 'This action cannot be automatically undone.' USING ERRCODE = '22023';
  END IF;

  IF v_log.target_table = 'feed_posts' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.feed_posts
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = CASE
             WHEN NULLIF(v_log.before_state->>'removed_at', '') IS NULL THEN NULL
             ELSE removal_source
           END,
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'comments_comments' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.comments_comments
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = CASE
             WHEN NULLIF(v_log.before_state->>'removed_at', '') IS NULL THEN NULL
             ELSE removal_source
           END,
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'transport_fare_complaints' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.transport_fare_complaints
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_by = NULLIF(v_log.before_state->>'removed_by', '')::uuid,
           removed_reason = v_log.before_state->>'removed_reason',
           removal_source = v_log.before_state->>'removal_source'
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'profiles_faculties' AND v_log.action = 'rename_faculty' THEN
    UPDATE public.profiles_faculties
       SET name = v_log.before_state->>'name',
           review_status = COALESCE(v_log.before_state->>'review_status', 'unreviewed')
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'profiles_departments' AND v_log.action = 'rename_department' THEN
    UPDATE public.profiles_departments
       SET name = v_log.before_state->>'name',
           review_status = COALESCE(v_log.before_state->>'review_status', 'unreviewed')
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'profiles_faculties' AND v_log.action = 'merge_faculty' THEN
    UPDATE public.profiles_faculties
       SET merged_into_id = NULL
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'profiles_departments' AND v_log.action = 'merge_department' THEN
    UPDATE public.profiles_departments
       SET merged_into_id = NULL
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'core_modules' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.core_modules
       SET is_enabled = COALESCE((v_log.before_state->>'is_enabled')::boolean, is_enabled),
           settings = COALESCE(v_log.before_state->'settings', settings),
           updated_at = now(),
           updated_by = public.core_current_user_id()
     WHERE id = v_log.target_id;
    v_applied := FOUND;
  END IF;

  IF NOT v_applied THEN
    RAISE EXCEPTION 'Target record could not be restored automatically.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.core_write_audit_log(
    'undo_' || v_log.action,
    'moderator',
    v_log.target_table,
    v_log.target_id,
    v_log.campus_id,
    v_log.after_state,
    v_log.before_state,
    false,
    COALESCE(v_note, 'Undid audit entry ' || p_log_id::text)
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Roll back admin actions since date (preview count + execute)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_preview_rollback_since(
  p_admin_id uuid,
  p_since timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'posts', count(*) FILTER (WHERE target_table = 'feed_posts'),
    'comments', count(*) FILTER (WHERE target_table = 'comments_comments'),
    'fare_complaints', count(*) FILTER (WHERE target_table = 'transport_fare_complaints'),
    'name_edits', count(*) FILTER (WHERE target_table IN ('profiles_faculties', 'profiles_departments')),
    'total', count(*)
  )
  FROM public.core_audit_log
  WHERE public.core_is_moderator()
    AND actor_id = p_admin_id
    AND actor_role = 'admin'
    AND is_reversible = true
    AND before_state IS NOT NULL
    AND created_at >= p_since
    AND target_table IN (
      'feed_posts',
      'comments_comments',
      'transport_fare_complaints',
      'profiles_faculties',
      'profiles_departments'
    );
$$;

CREATE OR REPLACE FUNCTION public.moderator_rollback_admin_since(
  p_admin_id uuid,
  p_since timestamptz,
  p_reason text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.core_audit_log%ROWTYPE;
  v_undone integer := 0;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  FOR v_row IN
    SELECT *
      FROM public.core_audit_log
     WHERE actor_id = p_admin_id
       AND actor_role = 'admin'
       AND is_reversible = true
       AND before_state IS NOT NULL
       AND created_at >= p_since
       AND target_table IN (
         'feed_posts',
         'comments_comments',
         'transport_fare_complaints',
         'profiles_faculties',
         'profiles_departments'
       )
     ORDER BY created_at DESC
  LOOP
    PERFORM public.moderator_undo_audit_action(
      v_row.id,
      COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Bulk rollback since ' || p_since::text)
    );
    v_undone := v_undone + 1;
  END LOOP;

  PERFORM public.core_write_audit_log(
    'rollback_admin_actions',
    'moderator',
    'core_admin_scopes',
    p_admin_id::text,
    NULL,
    jsonb_build_object('since', p_since),
    jsonb_build_object('undone_count', v_undone),
    false,
    NULLIF(trim(COALESCE(p_reason, '')), '')
  );

  RETURN v_undone;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. 30-day permanent purge (moderator-only; explicit 'PURGE' confirmation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_preview_purge_old_content()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'posts', (
      SELECT count(*) FROM public.feed_posts
       WHERE removed_at IS NOT NULL
         AND removed_at < (now() - interval '30 days')
    ),
    'comments', (
      SELECT count(*) FROM public.comments_comments
       WHERE removed_at IS NOT NULL
         AND removed_at < (now() - interval '30 days')
    ),
    'fare_complaints', (
      SELECT count(*) FROM public.transport_fare_complaints
       WHERE removed_at IS NOT NULL
         AND removed_at < (now() - interval '30 days')
    )
  )
  WHERE public.core_is_moderator();
$$;

CREATE OR REPLACE FUNCTION public.moderator_purge_old_content(
  p_confirm_text text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_posts integer := 0;
  v_comments integer := 0;
  v_complaints integer := 0;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_confirm_text, '')) <> 'PURGE' THEN
    RAISE EXCEPTION 'Type PURGE to confirm permanent removal.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.comments_comments
   WHERE removed_at IS NOT NULL
     AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_comments = ROW_COUNT;

  DELETE FROM public.feed_posts
   WHERE removed_at IS NOT NULL
     AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_posts = ROW_COUNT;

  DELETE FROM public.transport_fare_complaints
   WHERE removed_at IS NOT NULL
     AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_complaints = ROW_COUNT;

  PERFORM public.core_write_audit_log(
    'purge_old_content',
    'moderator',
    NULL,
    NULL,
    NULL,
    jsonb_build_object('retention_days', 30),
    jsonb_build_object(
      'posts_purged', v_posts,
      'comments_purged', v_comments,
      'fare_complaints_purged', v_complaints
    ),
    false,
    'Permanent purge of soft-deleted content older than 30 days'
  );

  RETURN jsonb_build_object(
    'posts', v_posts,
    'comments', v_comments,
    'fare_complaints', v_complaints
  );
END;
$$;

-- Least-privilege execution grants
REVOKE ALL ON FUNCTION public.moderator_toggle_module(text, boolean, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_lookup_user_id_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_list_admins() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_set_admin_scope(uuid, text[], text[], timestamptz, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_remove_admin(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_set_admin_frozen(uuid, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_list_temp_grants() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_review_temp_grant(uuid, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_list_audit_log(integer, integer, uuid, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_undo_audit_action(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_preview_rollback_since(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_rollback_admin_since(uuid, timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_preview_purge_old_content() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderator_purge_old_content(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.moderator_toggle_module(text, boolean, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_lookup_user_id_by_email(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_list_admins() TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_set_admin_scope(uuid, text[], text[], timestamptz, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_remove_admin(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_set_admin_frozen(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_list_temp_grants() TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_review_temp_grant(uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_list_audit_log(integer, integer, uuid, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_preview_rollback_since(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_rollback_admin_since(uuid, timestamptz, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_preview_purge_old_content() TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_purge_old_content(text) TO authenticated;
