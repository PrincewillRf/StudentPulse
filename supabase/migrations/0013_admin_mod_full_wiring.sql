-- ============================================================================
-- StudentPulse — Full Admin & Moderator Wiring (0013_admin_mod_full_wiring.sql)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0012_follow.sql
--
-- Fixes gaps discovered after Steps 9 (Places) and 10 (Complaints):
--   1. Reports & Admin Queue now cover ALL 5 target types:
--        post, comment, place, review, complaint
--      - reports_submit() validates target existence, derives real campus_id,
--        and blocks self-reporting for all 5 types.
--      - admin_can_moderate_report_target() checks real campus audience for
--        all 5 types.
--      - admin_list_open_reports() returns all 5 types with preview text.
--      - admin_resolve_report() performs audited Hide / Keep on all 5 types.
--   2. Moderator escalated complaints queue:
--      - moderator_list_escalated_complaints() lists complaints escalated via
--        "Ask moderator to act" WITHOUT exposing anonymous author identities
--        (viewing identity still requires the logged lookup RPC).
--   3. Moderator undo, bulk rollback, and 30-day permanent purge now cover
--      places_places, places_reviews, and complaints_complaints too.
--   4. Admin temporary privilege request RPC (respects 3/day & 20/week trigger):
--      - admin_request_temp_privilege(p_privilege, p_reason)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Real target campus authorization for ALL 5 report types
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

-- ----------------------------------------------------------------------------
-- 2. reports_submit(): derive real campus_id & validate all 5 target types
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
    SELECT p.id, p.author_id, p.is_all_campuses, p.where_campus_id
      INTO v_post_id, v_author_id, v_is_all_campuses, v_derived_campus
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
    SELECT c.post_id, c.author_id, p.is_all_campuses, p.where_campus_id
      INTO v_post_id, v_author_id, v_is_all_campuses, v_derived_campus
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
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.comments_comments
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = v_clean_id;
    v_auto_hidden := (v_count >= 3);
  END IF;

  RETURN jsonb_build_object(
    'report_count', v_count,
    'auto_hidden', v_auto_hidden
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. admin_list_open_reports(): return ALL 5 report types with preview text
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
      WHEN r.target_type = 'place' THEN (
        SELECT left(pl.name || ' — ' || pl.spot, 140)
          FROM public.places_places pl
         WHERE pl.id::text = r.target_id
      )
      WHEN r.target_type = 'review' THEN (
        SELECT left(rv.rating::text || '★ — ' || rv.comment, 140)
          FROM public.places_reviews rv
         WHERE rv.id::text = r.target_id
      )
      WHEN r.target_type = 'complaint' THEN (
        SELECT left(cp.category || ' — ' || cp.body, 140)
          FROM public.complaints_complaints cp
         WHERE cp.id::text = r.target_id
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
    AND r.target_type IN ('post', 'comment', 'place', 'review', 'complaint')
    AND public.admin_can_moderate_report_target(r.target_type, r.target_id, r.campus_id)
  ORDER BY r.created_at DESC;
$$;

-- ----------------------------------------------------------------------------
-- 4. admin_resolve_report(): audited Hide / Keep for ALL 5 target types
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
  v_target_table text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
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
    SELECT jsonb_build_object(
      'removed_at', p.removed_at,
      'is_hidden_by_reports', p.is_hidden_by_reports,
      'removed_reason', p.removed_reason
    ) INTO v_before FROM public.feed_posts p WHERE p.id::text = v_report.target_id;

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
    SELECT jsonb_build_object(
      'removed_at', c.removed_at,
      'is_hidden_by_reports', c.is_hidden_by_reports,
      'removed_reason', c.removed_reason
    ) INTO v_before FROM public.comments_comments c WHERE c.id::text = v_report.target_id;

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
    SELECT jsonb_build_object(
      'removed_at', pl.removed_at,
      'removed_reason', pl.removed_reason,
      'removal_source', pl.removal_source
    ) INTO v_before FROM public.places_places pl WHERE pl.id::text = v_report.target_id;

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
    SELECT jsonb_build_object(
      'removed_at', rv.removed_at,
      'removed_reason', rv.removed_reason,
      'removal_source', rv.removal_source
    ) INTO v_before FROM public.places_reviews rv WHERE rv.id::text = v_report.target_id;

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
    SELECT jsonb_build_object(
      'removed_at', cp.removed_at,
      'removed_reason', cp.removed_reason,
      'removal_source', cp.removal_source
    ) INTO v_before FROM public.complaints_complaints cp WHERE cp.id::text = v_report.target_id;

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

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Moderator queue for escalated complaints (NO anonymous author leak!)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderator_list_escalated_complaints()
RETURNS TABLE (
  complaint_id uuid,
  campus_id text,
  category text,
  body text,
  is_anonymous boolean,
  status text,
  escalation_note text,
  escalated_at timestamptz,
  removed_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    c.id AS complaint_id,
    c.campus_id,
    c.category,
    c.body,
    c.is_anonymous,
    c.status,
    c.escalation_note,
    c.escalated_at,
    c.removed_at
  FROM public.complaints_complaints c
  WHERE public.core_is_moderator()
    AND c.escalated_to_moderator = true
  ORDER BY c.escalated_at DESC NULLS LAST, c.created_at DESC
  LIMIT 100;
$$;

-- ----------------------------------------------------------------------------
-- 6. Extend Moderator undo, rollback, and 30-day purge to Steps 9 & 10 tables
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

  IF NOT v_log.is_reversible OR v_log.before_state IS NULL THEN
    RAISE EXCEPTION 'This action cannot be automatically undone.' USING ERRCODE = '22023';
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
    v_log.before_state,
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
    'posts', count(*) FILTER (WHERE target_table = 'feed_posts'),
    'comments', count(*) FILTER (WHERE target_table = 'comments_comments'),
    'fare_complaints', count(*) FILTER (WHERE target_table = 'transport_fare_complaints'),
    'places', count(*) FILTER (WHERE target_table IN ('places_places', 'places_reviews')),
    'complaints', count(*) FILTER (WHERE target_table = 'complaints_complaints'),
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
      'places_places',
      'places_reviews',
      'complaints_complaints',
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
         'places_places',
         'places_reviews',
         'complaints_complaints',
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

CREATE OR REPLACE FUNCTION public.moderator_preview_purge_old_content()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'posts', (SELECT count(*) FROM public.feed_posts WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days')),
    'comments', (SELECT count(*) FROM public.comments_comments WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days')),
    'fare_complaints', (SELECT count(*) FROM public.transport_fare_complaints WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days')),
    'places', (SELECT count(*) FROM public.places_places WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days')),
    'reviews', (SELECT count(*) FROM public.places_reviews WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days')),
    'complaints', (SELECT count(*) FROM public.complaints_complaints WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days'))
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
  v_fare_complaints integer := 0;
  v_places integer := 0;
  v_reviews integer := 0;
  v_complaints integer := 0;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;
  IF trim(COALESCE(p_confirm_text, '')) <> 'PURGE' THEN
    RAISE EXCEPTION 'Type PURGE to confirm permanent removal.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.comments_comments WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_comments = ROW_COUNT;

  DELETE FROM public.feed_posts WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_posts = ROW_COUNT;

  DELETE FROM public.transport_fare_complaints WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_fare_complaints = ROW_COUNT;

  DELETE FROM public.places_reviews WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_reviews = ROW_COUNT;

  DELETE FROM public.places_places WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
  GET DIAGNOSTICS v_places = ROW_COUNT;

  DELETE FROM public.complaints_complaints WHERE removed_at IS NOT NULL AND removed_at < (now() - interval '30 days');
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
      'fare_complaints_purged', v_fare_complaints,
      'places_purged', v_places,
      'reviews_purged', v_reviews,
      'complaints_purged', v_complaints
    ),
    false,
    'Permanent purge of soft-deleted content older than 30 days'
  );

  RETURN jsonb_build_object(
    'posts', v_posts,
    'comments', v_comments,
    'fare_complaints', v_fare_complaints,
    'places', v_places,
    'reviews', v_reviews,
    'complaints', v_complaints
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Admin temporary privilege request RPC (audited, 3/day & 20/week trigger)
-- ----------------------------------------------------------------------------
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

  RETURN v_id;
END;
$$;

-- Least-privilege grants
REVOKE ALL ON FUNCTION public.moderator_list_escalated_complaints() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_request_temp_privilege(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.moderator_list_escalated_complaints() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) TO authenticated;
