-- ============================================================================
-- StudentPulse — Step 6: Minimal Admin RPCs (0006_admin_actions.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0005_feed_votes.sql
--
-- Rules (StudentPulseDes.md Part 4, Step 6):
--   - Admin owns NO tables directly. All actions go through core_audit_log
--     and module tables via strictly scoped, parameterized SECURITY DEFINER RPCs.
--   - Admins can ONLY hide (soft-delete) or keep — NEVER permanently delete.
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
