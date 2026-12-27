-- ============================================================================
-- StudentPulse — Stabilisation: Security & Notifications Polish
-- File: supabase/migrations/0015_security_and_notifications_polish.sql
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0014_temp_grant_actions.sql
--
-- IMPORTANT: DO NOT RUN against studentpulse-live. Review and approve before
-- executing against studentpulse-dev.
--
-- Fixes in this migration:
--   1. [HIGH] Auth-before-lookup ordering (prevents P0002 existence leaks):
--        - places_admin_set_verified
--        - complaints_admin_set_status
--        - complaints_admin_escalate
--        - complaints_set_visibility
--        - admin_hide_disputed_notice
--        - admin_rename_faculty / admin_rename_department
--        - profiles_merge_faculties / profiles_merge_departments
--   2. [HIGH] Explicit REVOKE EXECUTE ... FROM PUBLIC, anon on all non-public
--        SECURITY DEFINER RPCs (Supabase default grants can expose PUBLIC/anon
--        unless explicitly revoked). Public RLS helpers stay granted to anon.
--   3. [MEDIUM] Add core_is_module_enabled('comments') checks to:
--        - comments_toggle_hide_by_poster
--        - comments_delete_own
--   4. [MEDIUM] Prevent double-undoing the same audit log entry in:
--        - moderator_undo_audit_action
--        - moderator_preview_rollback_since
--        - moderator_rollback_admin_since
--   5. [HIGH] Temp-grant DB enforcement & password-reset audit accuracy:
--        - admin_can_moderate_report_target honors active 'cross_campus_review'
--        - admin_rename_* / profiles_merge_* honor active 'bulk_name_cleanup'
--        - admin_authorize_password_reset_link no longer logs 'sent' prematurely
--        - admin_log_password_reset_link_outcome records actual 'sent'/'failed'
--   6. [MEDIUM] Wire internal follow_create_notification() on real state changes:
--        - reports_submit (only when transitioning to auto-hidden at 3 reports)
--        - admin_resolve_report (only when hiding a previously visible item)
--        - admin_hide_disputed_notice (only when hiding a visible notice)
--        - admin_request_temp_privilege (when reaching daily/weekly limit)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Comments module switch enforcement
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

  IF NOT public.core_is_module_enabled('comments') THEN
    RAISE EXCEPTION 'The comments module is currently switched off.'
      USING ERRCODE = 'P0001';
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

  IF NOT public.core_is_module_enabled('comments') THEN
    RAISE EXCEPTION 'The comments module is currently switched off.'
      USING ERRCODE = 'P0001';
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
-- 2. Auth-before-lookup ordering: Places & Complaints RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.places_admin_set_verified(
  p_place_id uuid,
  p_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_place public.places_places%ROWTYPE;
BEGIN
  -- Authorize BEFORE looking up any row so unauthorized callers never learn
  -- whether a record exists.
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'places') THEN
    RAISE EXCEPTION 'Not authorized to verify places.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_place FROM public.places_places WHERE id = p_place_id;
  IF v_place.id IS NULL THEN
    RAISE EXCEPTION 'Place not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_place.campus_id, 'places') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.places_places
     SET is_verified = p_verified,
         verified_by = CASE WHEN p_verified THEN v_uid ELSE NULL END,
         verified_at = CASE WHEN p_verified THEN now() ELSE NULL END,
         last_confirmed_at = CASE WHEN p_verified THEN now() ELSE last_confirmed_at END,
         updated_at = now()
   WHERE id = p_place_id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_verified THEN 'verify_place' ELSE 'unverify_place' END,
    'places',
    'places_places',
    p_place_id::text,
    v_place.campus_id,
    jsonb_build_object('is_verified', v_place.is_verified),
    jsonb_build_object('is_verified', p_verified),
    true,
    NULL
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complaints_admin_set_status(
  p_complaint_id uuid,
  p_status text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_row public.complaints_complaints%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized to update complaint status.' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('open', 'looking_at', 'resolved') THEN
    RAISE EXCEPTION 'Status must be open, looking_at, or resolved.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_row.campus_id, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.complaints_complaints
     SET status = p_status,
         updated_at = now()
   WHERE id = p_complaint_id;

  PERFORM public.core_write_audit_log(
    'set_complaint_status',
    'complaints',
    'complaints_complaints',
    p_complaint_id::text,
    v_row.campus_id,
    jsonb_build_object('status', v_row.status),
    jsonb_build_object('status', p_status),
    true,
    NULL
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complaints_admin_escalate(
  p_complaint_id uuid,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_row public.complaints_complaints%ROWTYPE;
  v_clean_note text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized to escalate complaints.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_row.campus_id, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.complaints_complaints
     SET escalated_to_moderator = true,
         escalated_at = now(),
         escalated_by = v_uid,
         escalation_note = left(COALESCE(v_clean_note, 'Asked moderator to review'), 300),
         updated_at = now()
   WHERE id = p_complaint_id;

  PERFORM public.core_write_audit_log(
    'escalate_complaint',
    'complaints',
    'complaints_complaints',
    p_complaint_id::text,
    v_row.campus_id,
    jsonb_build_object('escalated_to_moderator', v_row.escalated_to_moderator),
    jsonb_build_object('escalated_to_moderator', true),
    false,
    v_clean_note
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complaints_set_visibility(
  p_complaint_id uuid,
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
  v_actor_role text;
  v_row public.complaints_complaints%ROWTYPE;
  v_clean_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
BEGIN
  -- Authorize BEFORE querying row existence.
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized to moderate complaints.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'restore') THEN
    RAISE EXCEPTION 'Decision must be hide or restore.' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'restore' AND NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Only moderators can restore hidden complaints.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_row.campus_id, 'complaints') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  IF p_decision = 'hide' AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Provide a reason when hiding a complaint.' USING ERRCODE = '22023';
  END IF;

  v_actor_role := public.core_get_role(v_uid);
  v_before := jsonb_build_object(
    'removed_at', v_row.removed_at,
    'removed_reason', v_row.removed_reason,
    'removal_source', v_row.removal_source
  );

  IF p_decision = 'hide' THEN
    UPDATE public.complaints_complaints
       SET removed_at = now(),
           removed_by = v_uid,
           removed_reason = v_clean_reason,
           removal_source = CASE WHEN v_actor_role = 'moderator' THEN 'moderator_hide' ELSE 'admin_hide' END,
           updated_at = now()
     WHERE id = p_complaint_id;
  ELSE
    UPDATE public.complaints_complaints
       SET removed_at = NULL,
           removed_by = NULL,
           removed_reason = NULL,
           removal_source = NULL,
           updated_at = now()
     WHERE id = p_complaint_id;
  END IF;

  SELECT jsonb_build_object(
    'removed_at', c.removed_at,
    'removed_reason', c.removed_reason,
    'removal_source', c.removal_source,
    'decision', p_decision
  ) INTO v_after
    FROM public.complaints_complaints c
   WHERE c.id = p_complaint_id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_decision = 'hide' THEN 'hide_complaint' ELSE 'restore_complaint' END,
    'complaints',
    'complaints_complaints',
    p_complaint_id::text,
    v_row.campus_id,
    v_before,
    v_after,
    true,
    v_clean_reason
  );

  -- Notify author privately only when transitioning from visible -> hidden.
  IF p_decision = 'hide' AND v_row.removed_at IS NULL AND v_row.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_row.author_id,
      'report',
      'Your complaint was hidden',
      'A campus admin or moderator hid your complaint. Reason: ' || v_clean_reason || '.',
      '/complaints'
    );
  END IF;

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Auth-before-lookup & active temp-grant enforcement for admin name cleanup
--    and cross-campus report review
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_can_moderate_report_target(
  p_target_type text,
  p_target_id text,
  p_fallback_campus_id text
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
    WHEN NOT public.core_is_active_admin(NULL, 'reports') THEN false
    -- Approved, unexpired 'cross_campus_review' grant allows reviewing any
    -- campus's reports while the admin remains active and unfrozen.
    WHEN public.admin_has_active_temp_grant('cross_campus_review') THEN true
    WHEN p_target_type = 'post' THEN EXISTS (
      SELECT 1
        FROM public.feed_posts p
       WHERE p.id::text = p_target_id
         AND (
           p.is_all_campuses = true
           OR EXISTS (
             SELECT 1
               FROM public.feed_post_audiences a
              WHERE a.post_id = p.id
                AND public.core_is_active_admin(a.campus_id, 'reports')
           )
         )
    )
    WHEN p_target_type = 'comment' THEN EXISTS (
      SELECT 1
        FROM public.comments_comments c
        JOIN public.feed_posts p ON p.id = c.post_id
       WHERE c.id::text = p_target_id
         AND (
           p.is_all_campuses = true
           OR EXISTS (
             SELECT 1
               FROM public.feed_post_audiences a
              WHERE a.post_id = p.id
                AND public.core_is_active_admin(a.campus_id, 'reports')
           )
         )
    )
    WHEN p_target_type = 'place' THEN EXISTS (
      SELECT 1
        FROM public.places_places pl
       WHERE pl.id::text = p_target_id
         AND public.core_is_active_admin(pl.campus_id, 'reports')
    )
    WHEN p_target_type = 'review' THEN EXISTS (
      SELECT 1
        FROM public.places_reviews rv
        JOIN public.places_places pl ON pl.id = rv.place_id
       WHERE rv.id::text = p_target_id
         AND public.core_is_active_admin(pl.campus_id, 'reports')
    )
    WHEN p_target_type = 'complaint' THEN EXISTS (
      SELECT 1
        FROM public.complaints_complaints cp
       WHERE cp.id::text = p_target_id
         AND public.core_is_active_admin(cp.campus_id, 'reports')
    )
    ELSE false
  END;
$$;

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
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to rename faculties.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean) < 2 OR char_length(v_clean) > 120 THEN
    RAISE EXCEPTION 'Name must be between 2 and 120 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rec FROM public.profiles_faculties WHERE id = p_faculty_id;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'Faculty not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.core_is_active_admin(v_rec.campus_id, 'profiles')
    OR public.admin_has_active_temp_grant('bulk_name_cleanup')
  ) THEN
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
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to rename departments.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean) < 2 OR char_length(v_clean) > 120 THEN
    RAISE EXCEPTION 'Name must be between 2 and 120 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rec FROM public.profiles_departments WHERE id = p_department_id;
  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'Department not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.core_is_active_admin(v_rec.campus_id, 'profiles')
    OR public.admin_has_active_temp_grant('bulk_name_cleanup')
  ) THEN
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
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to merge faculties.' USING ERRCODE = '42501';
  END IF;

  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_faculties WHERE id = p_source_id;
  SELECT * INTO v_tgt FROM public.profiles_faculties WHERE id = p_target_id;

  IF v_src.id IS NULL OR v_tgt.id IS NULL THEN
    RAISE EXCEPTION 'Faculty record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.admin_has_active_temp_grant('bulk_name_cleanup')
    OR (
      public.core_is_active_admin(v_src.campus_id, 'profiles')
      AND public.core_is_active_admin(v_tgt.campus_id, 'profiles')
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized for both campuses.' USING ERRCODE = '42501';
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
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to merge departments.' USING ERRCODE = '42501';
  END IF;

  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_departments WHERE id = p_source_id;
  SELECT * INTO v_tgt FROM public.profiles_departments WHERE id = p_target_id;

  IF v_src.id IS NULL OR v_tgt.id IS NULL THEN
    RAISE EXCEPTION 'Department record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.admin_has_active_temp_grant('bulk_name_cleanup')
    OR (
      public.core_is_active_admin(v_src.campus_id, 'profiles')
      AND public.core_is_active_admin(v_tgt.campus_id, 'profiles')
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized for both campuses.' USING ERRCODE = '42501';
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

-- ----------------------------------------------------------------------------
-- 4. Password-reset grant: separate authorization check from post-send audit log
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_authorize_password_reset_link(
  p_target_email text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_email text := lower(trim(COALESCE(p_target_email, '')));
BEGIN
  IF char_length(v_clean_email) < 3 OR position('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.admin_has_active_temp_grant('send_password_reset') THEN
    RAISE EXCEPTION 'You do not have an active password reset grant.'
      USING ERRCODE = '42501';
  END IF;

  -- Authorization check ONLY. Do NOT write a 'sent' audit row before the
  -- email call actually completes; call admin_log_password_reset_link_outcome()
  -- after resetPasswordForEmail() returns.
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_log_password_reset_link_outcome(
  p_target_email text,
  p_outcome text,
  p_error_detail text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_email text := lower(trim(COALESCE(p_target_email, '')));
  v_outcome text := lower(trim(COALESCE(p_outcome, '')));
  v_detail text := NULLIF(left(trim(COALESCE(p_error_detail, '')), 240), '');
BEGIN
  IF NOT public.admin_has_active_temp_grant('send_password_reset') THEN
    RAISE EXCEPTION 'You do not have an active password reset grant.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_email) < 3 OR position('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  IF v_outcome NOT IN ('sent', 'failed') THEN
    RAISE EXCEPTION 'Outcome must be sent or failed.' USING ERRCODE = '22023';
  END IF;

  PERFORM public.core_write_audit_log(
    CASE
      WHEN v_outcome = 'sent' THEN 'send_password_reset_link'
      ELSE 'send_password_reset_link_failed'
    END,
    'admin',
    'auth.users',
    v_clean_email,
    NULL,
    NULL,
    jsonb_build_object(
      'action', 'password_reset_email',
      'outcome', v_outcome,
      'error_detail', v_detail
    ),
    false,
    CASE
      WHEN v_outcome = 'sent' THEN 'Sent password reset link using temporary privilege grant (cannot be undone)'
      ELSE COALESCE('Password reset link failed to send: ' || v_detail, 'Password reset link failed to send')
    END
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Moderator double-undo prevention
-- ----------------------------------------------------------------------------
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

  IF v_log.action LIKE 'undo_%' THEN
    RAISE EXCEPTION 'An undo entry cannot be undone automatically.' USING ERRCODE = '22023';
  END IF;

  IF NOT v_log.is_reversible OR v_log.before_state IS NULL THEN
    RAISE EXCEPTION 'This action cannot be automatically undone.' USING ERRCODE = '22023';
  END IF;

  -- Prevent undoing the same audit entry more than once.
  IF EXISTS (
    SELECT 1
      FROM public.core_audit_log l
     WHERE l.action = 'undo_' || v_log.action
       AND (
         l.after_state->>'undone_log_id' = p_log_id::text
         OR l.note = 'Undid audit entry ' || p_log_id::text
         OR l.note LIKE '%' || p_log_id::text || '%'
       )
  ) THEN
    RAISE EXCEPTION 'This audit entry has already been undone.' USING ERRCODE = '22023';
  END IF;

  IF v_log.target_table = 'feed_posts' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.feed_posts
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = CASE WHEN NULLIF(v_log.before_state->>'removed_at', '') IS NULL THEN NULL ELSE removal_source END,
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'comments_comments' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.comments_comments
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = CASE WHEN NULLIF(v_log.before_state->>'removed_at', '') IS NULL THEN NULL ELSE removal_source END,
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

  ELSIF v_log.target_table = 'places_places' AND v_log.action IN ('verify_place', 'unverify_place') THEN
    UPDATE public.places_places
       SET is_verified = COALESCE((v_log.before_state->>'is_verified')::boolean, false),
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'places_places' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.places_places
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           removal_source = v_log.before_state->>'removal_source',
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'places_reviews' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.places_reviews
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           removal_source = v_log.before_state->>'removal_source',
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'complaints_complaints' AND v_log.action = 'set_complaint_status' THEN
    UPDATE public.complaints_complaints
       SET status = COALESCE(v_log.before_state->>'status', 'open'),
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'complaints_complaints' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.complaints_complaints
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           removal_source = v_log.before_state->>'removal_source',
           updated_at = now()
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
    UPDATE public.profiles_faculties SET merged_into_id = NULL WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'profiles_departments' AND v_log.action = 'merge_department' THEN
    UPDATE public.profiles_departments SET merged_into_id = NULL WHERE id::text = v_log.target_id;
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
    COALESCE(v_log.before_state, '{}'::jsonb) || jsonb_build_object('undone_log_id', p_log_id::text),
    false,
    COALESCE(v_note, 'Undid audit entry ' || p_log_id::text)
  );

  RETURN true;
END;
$$;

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
    'posts', count(*) FILTER (WHERE l.target_table = 'feed_posts'),
    'comments', count(*) FILTER (WHERE l.target_table = 'comments_comments'),
    'fare_complaints', count(*) FILTER (WHERE l.target_table = 'transport_fare_complaints'),
    'places', count(*) FILTER (WHERE l.target_table IN ('places_places', 'places_reviews')),
    'complaints', count(*) FILTER (WHERE l.target_table = 'complaints_complaints'),
    'name_edits', count(*) FILTER (WHERE l.target_table IN ('profiles_faculties', 'profiles_departments')),
    'total', count(*)
  )
  FROM public.core_audit_log l
  WHERE public.core_is_moderator()
    AND l.actor_id = p_admin_id
    AND l.actor_role = 'admin'
    AND l.is_reversible = true
    AND l.before_state IS NOT NULL
    AND l.action NOT LIKE 'undo_%'
    AND l.created_at >= p_since
    AND l.target_table IN (
      'feed_posts',
      'comments_comments',
      'transport_fare_complaints',
      'places_places',
      'places_reviews',
      'complaints_complaints',
      'profiles_faculties',
      'profiles_departments'
    )
    AND NOT EXISTS (
      SELECT 1
        FROM public.core_audit_log u
       WHERE u.action = 'undo_' || l.action
         AND (
           u.after_state->>'undone_log_id' = l.id::text
           OR u.note = 'Undid audit entry ' || l.id::text
           OR u.note LIKE '%' || l.id::text || '%'
         )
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
    SELECT l.*
      FROM public.core_audit_log l
     WHERE l.actor_id = p_admin_id
       AND l.actor_role = 'admin'
       AND l.is_reversible = true
       AND l.before_state IS NOT NULL
       AND l.action NOT LIKE 'undo_%'
       AND l.created_at >= p_since
       AND l.target_table IN (
         'feed_posts',
         'comments_comments',
         'transport_fare_complaints',
         'places_places',
         'places_reviews',
         'complaints_complaints',
         'profiles_faculties',
         'profiles_departments'
       )
       AND NOT EXISTS (
         SELECT 1
           FROM public.core_audit_log u
          WHERE u.action = 'undo_' || l.action
            AND (
              u.after_state->>'undone_log_id' = l.id::text
              OR u.note = 'Undid audit entry ' || l.id::text
              OR u.note LIKE '%' || l.id::text || '%'
            )
       )
     ORDER BY l.created_at DESC
  LOOP
    PERFORM public.moderator_undo_audit_action(
      v_row.id,
      COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Bulk rollback since ' || p_since::text)
        || ' [log:' || v_row.id::text || ']'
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
-- 6. Notifications wired strictly on real state transitions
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
  v_clean_id text := trim(COALESCE(p_target_id, ''));
  v_post_id uuid;
  v_author_id uuid;
  v_is_all_campuses boolean := false;
  v_was_auto_hidden boolean := false;
  v_derived_campus text;
  v_count integer := 0;
  v_auto_hidden boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report content.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('reports') THEN
    RAISE EXCEPTION 'The reports module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_target_type = 'post' THEN
    SELECT p.id, p.author_id, p.is_all_campuses, p.where_campus_id, p.is_hidden_by_reports
      INTO v_post_id, v_author_id, v_is_all_campuses, v_derived_campus, v_was_auto_hidden
      FROM public.feed_posts p
     WHERE p.id::text = v_clean_id
       AND p.removed_at IS NULL;

    IF v_post_id IS NULL THEN
      RAISE EXCEPTION 'Post not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_author_id = v_uid THEN
      RAISE EXCEPTION 'You cannot report your own post.' USING ERRCODE = '42501';
    END IF;

    IF v_is_all_campuses THEN
      v_derived_campus := NULL;
    ELSE
      SELECT a.campus_id INTO v_derived_campus
        FROM public.feed_post_audiences a
       WHERE a.post_id = v_post_id
       ORDER BY a.campus_id
       LIMIT 1;
    END IF;

  ELSIF p_target_type = 'comment' THEN
    SELECT c.post_id, c.author_id, p.is_all_campuses, p.where_campus_id, c.is_hidden_by_reports
      INTO v_post_id, v_author_id, v_is_all_campuses, v_derived_campus, v_was_auto_hidden
      FROM public.comments_comments c
      JOIN public.feed_posts p ON p.id = c.post_id
     WHERE c.id::text = v_clean_id
       AND c.removed_at IS NULL;

    IF v_post_id IS NULL THEN
      RAISE EXCEPTION 'Comment not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_author_id = v_uid THEN
      RAISE EXCEPTION 'You cannot report your own comment.' USING ERRCODE = '42501';
    END IF;

    IF v_is_all_campuses THEN
      v_derived_campus := NULL;
    ELSE
      SELECT a.campus_id INTO v_derived_campus
        FROM public.feed_post_audiences a
       WHERE a.post_id = v_post_id
       ORDER BY a.campus_id
       LIMIT 1;
    END IF;

  ELSIF p_target_type = 'place' THEN
    SELECT pl.added_by, pl.campus_id
      INTO v_author_id, v_derived_campus
      FROM public.places_places pl
     WHERE pl.id::text = v_clean_id
       AND pl.removed_at IS NULL;

    IF v_derived_campus IS NULL THEN
      RAISE EXCEPTION 'Place not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_author_id = v_uid THEN
      RAISE EXCEPTION 'You cannot report a place you added.' USING ERRCODE = '42501';
    END IF;

  ELSIF p_target_type = 'review' THEN
    SELECT rv.author_id, pl.campus_id
      INTO v_author_id, v_derived_campus
      FROM public.places_reviews rv
      JOIN public.places_places pl ON pl.id = rv.place_id
     WHERE rv.id::text = v_clean_id
       AND rv.removed_at IS NULL;

    IF v_derived_campus IS NULL THEN
      RAISE EXCEPTION 'Review not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_author_id = v_uid THEN
      RAISE EXCEPTION 'You cannot report your own review.' USING ERRCODE = '42501';
    END IF;

  ELSIF p_target_type = 'complaint' THEN
    SELECT cp.author_id, cp.campus_id
      INTO v_author_id, v_derived_campus
      FROM public.complaints_complaints cp
     WHERE cp.id::text = v_clean_id
       AND cp.removed_at IS NULL;

    IF v_derived_campus IS NULL THEN
      RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_author_id = v_uid THEN
      RAISE EXCEPTION 'You cannot report your own complaint.' USING ERRCODE = '42501';
    END IF;

  ELSE
    RAISE EXCEPTION 'Unsupported report target type.' USING ERRCODE = '22023';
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
    v_clean_id,
    v_derived_campus,
    p_reason,
    NULLIF(trim(COALESCE(p_note, '')), '')
  )
  ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING;

  SELECT count(DISTINCT reporter_id) INTO v_count
    FROM public.reports_reports
   WHERE target_type = p_target_type
     AND target_id = v_clean_id
     AND status = 'open';

  IF p_target_type = 'post' THEN
    UPDATE public.feed_posts
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = v_clean_id;
    v_auto_hidden := (v_count >= 3);

    IF v_auto_hidden AND NOT COALESCE(v_was_auto_hidden, false) AND v_author_id IS NOT NULL THEN
      PERFORM public.follow_create_notification(
        v_author_id,
        'report',
        'Your post is temporarily hidden',
        'Three students reported your post, so it is hidden until a campus admin reviews it.',
        '/posts/' || v_post_id::text
      );
    END IF;
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.comments_comments
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = v_clean_id;
    v_auto_hidden := (v_count >= 3);

    IF v_auto_hidden AND NOT COALESCE(v_was_auto_hidden, false) AND v_author_id IS NOT NULL THEN
      PERFORM public.follow_create_notification(
        v_author_id,
        'report',
        'Your comment is temporarily hidden',
        'Three students reported your comment, so it is hidden until a campus admin reviews it.',
        '/posts/' || v_post_id::text
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'report_count', v_count,
    'auto_hidden', v_auto_hidden
  );
END;
$$;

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
  v_target_table text;
  v_target_author_id uuid;
  v_notify_link text;
  v_was_hidden boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'reports') THEN
    RAISE EXCEPTION 'Not authorized to resolve reports.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'keep') THEN
    RAISE EXCEPTION 'Decision must be hide or keep.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_report FROM public.reports_reports WHERE id = p_report_id;
  IF v_report.id IS NULL THEN
    RAISE EXCEPTION 'Report not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.admin_can_moderate_report_target(
    v_report.target_type,
    v_report.target_id,
    v_report.campus_id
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
    v_target_table := 'feed_posts';
    SELECT p.author_id, (p.removed_at IS NOT NULL), jsonb_build_object(
      'removed_at', p.removed_at,
      'is_hidden_by_reports', p.is_hidden_by_reports,
      'removed_reason', p.removed_reason
    ) INTO v_target_author_id, v_was_hidden, v_before
      FROM public.feed_posts p WHERE p.id::text = v_report.target_id;
    v_notify_link := '/posts/' || v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.feed_posts
         SET removed_at = now(), removed_by = v_uid, removed_reason = v_hide_reason,
             removal_source = v_source, is_hidden_by_reports = false, updated_at = now()
       WHERE id::text = v_report.target_id;
    ELSE
      UPDATE public.feed_posts
         SET is_hidden_by_reports = false, updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', p.removed_at, 'is_hidden_by_reports', p.is_hidden_by_reports,
      'removed_reason', p.removed_reason, 'decision', p_decision
    ) INTO v_after FROM public.feed_posts p WHERE p.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'comment' THEN
    v_target_table := 'comments_comments';
    SELECT c.author_id, (c.removed_at IS NOT NULL), '/posts/' || c.post_id::text,
      jsonb_build_object(
        'removed_at', c.removed_at,
        'is_hidden_by_reports', c.is_hidden_by_reports,
        'removed_reason', c.removed_reason
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.comments_comments c WHERE c.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.comments_comments
         SET removed_at = now(), removed_by = v_uid, removed_reason = v_hide_reason,
             removal_source = v_source, is_hidden_by_reports = false, updated_at = now()
       WHERE id::text = v_report.target_id;
    ELSE
      UPDATE public.comments_comments
         SET is_hidden_by_reports = false, updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', c.removed_at, 'is_hidden_by_reports', c.is_hidden_by_reports,
      'removed_reason', c.removed_reason, 'decision', p_decision
    ) INTO v_after FROM public.comments_comments c WHERE c.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'place' THEN
    v_target_table := 'places_places';
    SELECT pl.added_by, (pl.removed_at IS NOT NULL), '/places/' || pl.id::text,
      jsonb_build_object(
        'removed_at', pl.removed_at,
        'removed_reason', pl.removed_reason,
        'removal_source', pl.removal_source
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.places_places pl WHERE pl.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.places_places
         SET removed_at = now(), removed_by = v_uid, removed_reason = v_hide_reason,
             removal_source = v_source, updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', pl.removed_at, 'removed_reason', pl.removed_reason,
      'removal_source', pl.removal_source, 'decision', p_decision
    ) INTO v_after FROM public.places_places pl WHERE pl.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'review' THEN
    v_target_table := 'places_reviews';
    SELECT rv.author_id, (rv.removed_at IS NOT NULL), '/places/' || rv.place_id::text,
      jsonb_build_object(
        'removed_at', rv.removed_at,
        'removed_reason', rv.removed_reason,
        'removal_source', rv.removal_source
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.places_reviews rv WHERE rv.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.places_reviews
         SET removed_at = now(), removed_by = v_uid, removed_reason = v_hide_reason,
             removal_source = v_source, updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', rv.removed_at, 'removed_reason', rv.removed_reason,
      'removal_source', rv.removal_source, 'decision', p_decision
    ) INTO v_after FROM public.places_reviews rv WHERE rv.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'complaint' THEN
    v_target_table := 'complaints_complaints';
    SELECT cp.author_id, (cp.removed_at IS NOT NULL), '/complaints',
      jsonb_build_object(
        'removed_at', cp.removed_at,
        'removed_reason', cp.removed_reason,
        'removal_source', cp.removal_source
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.complaints_complaints cp WHERE cp.id::text = v_report.target_id;

    IF p_decision = 'hide' THEN
      UPDATE public.complaints_complaints
         SET removed_at = now(), removed_by = v_uid, removed_reason = v_hide_reason,
             removal_source = v_source, updated_at = now()
       WHERE id::text = v_report.target_id;
    END IF;

    SELECT jsonb_build_object(
      'removed_at', cp.removed_at, 'removed_reason', cp.removed_reason,
      'removal_source', cp.removal_source, 'decision', p_decision
    ) INTO v_after FROM public.complaints_complaints cp WHERE cp.id::text = v_report.target_id;

  ELSE
    RAISE EXCEPTION 'Unsupported report target type.' USING ERRCODE = '22023';
  END IF;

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
    v_target_table,
    v_report.target_id,
    v_report.campus_id,
    v_before,
    v_after,
    true,
    v_hide_reason
  );

  -- Notify the content author privately only when actually hidden (never leaks
  -- anonymous complaint author ID to the admin).
  IF p_decision = 'hide' AND NOT COALESCE(v_was_hidden, false) AND v_target_author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_target_author_id,
      'report',
      'Your ' || v_report.target_type || ' was hidden',
      'A campus admin or moderator hid your ' || v_report.target_type || ' after review. Reason: ' || v_hide_reason || '.',
      v_notify_link
    );
  END IF;

  RETURN true;
END;
$$;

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
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'feed') THEN
    RAISE EXCEPTION 'Not authorized to hide notices.' USING ERRCODE = '42501';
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
    OR public.admin_has_active_temp_grant('cross_campus_review')
    OR v_post.is_all_campuses = true
    OR EXISTS (
      SELECT 1
        FROM public.feed_post_audiences a
       WHERE a.post_id = v_post.id
         AND public.core_is_active_admin(a.campus_id, 'feed')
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

  IF v_post.removed_at IS NULL AND v_post.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_post.author_id,
      'report',
      'Your notice was hidden',
      'A campus admin or moderator hid your disputed notice. Reason: ' || v_reason || '.',
      '/posts/' || p_post_id::text
    );
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_request_temp_privilege(
  p_privilege text,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_priv text := trim(COALESCE(p_privilege, ''));
  v_clean_reason text := trim(COALESCE(p_reason, ''));
  v_id uuid;
  v_daily_limit integer := 3;
  v_weekly_limit integer := 20;
  v_daily_count integer := 0;
  v_weekly_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, NULL) OR public.core_is_moderator() THEN
    RAISE EXCEPTION 'Only active admins can request temporary privileges.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.core_temp_grants (admin_id, privilege, reason, status)
  VALUES (v_uid, v_clean_priv, v_clean_reason, 'pending')
  RETURNING id INTO v_id;

  PERFORM public.core_write_audit_log(
    'temp_grant_requested',
    'admin',
    'core_temp_grants',
    v_id::text,
    NULL,
    NULL,
    jsonb_build_object('privilege', v_clean_priv, 'status', 'pending'),
    false,
    v_clean_reason
  );

  -- Notify the admin if this accepted request just reached their rolling limit.
  -- (Rejected inserts roll back automatically in Postgres, so notifications are
  -- emitted only on committed successes.)
  SELECT COALESCE(daily_request_limit, 3), COALESCE(weekly_request_limit, 20)
    INTO v_daily_limit, v_weekly_limit
    FROM public.core_admin_scopes
   WHERE user_id = v_uid;

  SELECT count(*)::integer INTO v_daily_count
    FROM public.core_temp_grants
   WHERE admin_id = v_uid
     AND created_at >= (now() - interval '24 hours');

  SELECT count(*)::integer INTO v_weekly_count
    FROM public.core_temp_grants
   WHERE admin_id = v_uid
     AND created_at >= (now() - interval '7 days');

  IF v_daily_count >= v_daily_limit OR v_weekly_count >= v_weekly_limit THEN
    PERFORM public.follow_create_notification(
      v_uid,
      'system',
      'Temporary access limit reached',
      'You have used your temporary privilege request limit (' || v_daily_count::text || '/' || v_daily_limit::text || ' in 24h, ' || v_weekly_count::text || '/' || v_weekly_limit::text || ' in 7d).',
      '/admin'
    );
  END IF;

  RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Explicit REVOKE EXECUTE ... FROM PUBLIC, anon on ALL non-public RPCs
--    (Keeps PUBLIC/anon access ONLY on RLS helpers needed for guest reads:
--     core_current_user_id, core_is_module_enabled, core_is_moderator,
--     core_is_active_admin, feed_can_view_post, feed_admin_in_post_audience,
--     comments_admin_can_view.)
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.core_touch_last_active() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.core_get_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.core_get_role(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.core_write_audit_log(text, text, text, text, text, jsonb, jsonb, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.core_is_moderator() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.core_is_active_admin(text, text) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.profiles_admin_list_member_summary(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_moderator_view_private(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_anonymize_own_account() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_merge_faculties(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_merge_departments(uuid, uuid) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.feed_create_post(
  text, text, text, text, date, text, date, text, text, date, text,
  boolean, text[], uuid, uuid, integer[]
) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.feed_delete_own_post(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.feed_is_post_author(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.feed_is_active_post_author(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.feed_cast_notice_vote(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.feed_list_disputed_notices() FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.comments_toggle_hide_by_poster(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.comments_delete_own(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.admin_can_moderate_report_target(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_open_reports() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_resolve_report(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_rename_faculty(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_rename_department(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_has_active_temp_grant(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_authorize_password_reset_link(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_log_password_reset_link_outcome(text, text, text) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.transport_cast_fare_vote(text, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.transport_submit_fare_complaint(text, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.transport_set_fare_complaint_visibility(uuid, text, text) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.moderator_toggle_module(text, boolean, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_lookup_user_id_by_email(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_list_admins() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_set_admin_scope(uuid, text[], text[], timestamptz, integer, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_remove_admin(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_set_admin_frozen(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_list_temp_grants() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_review_temp_grant(uuid, text, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_list_audit_log(integer, integer, uuid, text, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_preview_rollback_since(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_rollback_admin_since(uuid, timestamptz, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_preview_purge_old_content() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_purge_old_content(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_list_escalated_complaints() FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.places_create_place(text, text, text, text, text, text, text, text, text, text[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.places_upsert_review(uuid, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.places_submit_check(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.places_admin_set_verified(uuid, boolean) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.complaints_create(text, text, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_toggle_plusone(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_admin_set_status(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_admin_escalate(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_moderator_view_author(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_set_visibility(uuid, text, text) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.follow_toggle(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.follow_mark_notification_read(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.follow_mark_all_notifications_read() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.follow_create_notification(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- Re-assert authenticated grants on the newly created/updated RPCs.
GRANT EXECUTE ON FUNCTION public.admin_log_password_reset_link_outcome(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_authorize_password_reset_link(text) TO authenticated;
