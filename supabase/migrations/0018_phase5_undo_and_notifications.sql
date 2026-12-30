-- ============================================================================
-- Migration 0018: Phase 5 — Double-Undo Hardening, Full Admin Undo/Rollback
--                 & Notification Dedup
-- ============================================================================
-- Apply on studentpulse-dev ONLY (never studentpulse-live).
-- Idempotent: safe to re-run.
--
-- Fixes:
--   1. [HIGH] Double-undo race in moderator_undo_audit_action:
--      - Adds pg_advisory_xact_lock on p_log_id before duplicate check.
--      - Adds unique partial index on core_audit_log.after_state->>'undone_log_id'
--        for undo_* rows as a DB-level safety belt.
--      - Restores removal_source accurately from before_state for feed_posts
--        and comments_comments (matching places/complaints undo behavior).
--   2. [HIGH] Full admin Undo & Rollback coverage:
--      - complaints_admin_escalate is now reversible (saves full before_state).
--      - admin_resolve_report records removal_source + resolved_report_ids so
--        undoing hide_*/keep_* also reopens resolved reports for re-review.
--      - profiles_merge_faculties / profiles_merge_departments record moved IDs
--        and prior review_status so undo fully restores profiles/departments.
--      - moderator_preview_rollback_since / moderator_rollback_admin_since
--        exclude already-undone entries so bulk rollback never crashes.
--   3. [MEDIUM] Disputed notice & temp-grant hardening:
--      - admin_hide_disputed_notice enforces type = 'notice', locks row FOR
--        UPDATE to prevent double-notify, and requires moderator or
--        cross_campus_review temp grant for all-campus notices.
--      - admin_request_temp_privilege validates privilege and reason lengths
--        with clear errors and notifies once upon crossing the cap (=).
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_core_audit_log_unique_undone_log_id
  ON public.core_audit_log ((after_state->>'undone_log_id'))
  WHERE action LIKE 'undo_%'
    AND (after_state->>'undone_log_id') IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 1. Race-safe moderator_undo_audit_action (covers every reversible admin action)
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
  v_moved_profiles uuid[];
  v_moved_depts uuid[];
  v_reopen_reports uuid[];
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent undo attempts for the same audit log row.
  PERFORM pg_advisory_xact_lock(hashtext('moderator_undo_audit_action:' || p_log_id::text));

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
         OR l.note LIKE '%[log:' || p_log_id::text || ']%'
       )
  ) THEN
    RAISE EXCEPTION 'This audit entry has already been undone.' USING ERRCODE = '22023';
  END IF;

  IF v_log.target_table = 'feed_posts' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.feed_posts
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = v_log.before_state->>'removal_source',
           updated_at = now()
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

  ELSIF v_log.target_table = 'comments_comments' AND v_log.target_id IS NOT NULL THEN
    UPDATE public.comments_comments
       SET removed_at = NULLIF(v_log.before_state->>'removed_at', '')::timestamptz,
           removed_reason = v_log.before_state->>'removed_reason',
           is_hidden_by_reports = COALESCE((v_log.before_state->>'is_hidden_by_reports')::boolean, false),
           removal_source = v_log.before_state->>'removal_source',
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

  ELSIF v_log.target_table = 'complaints_complaints' AND v_log.action = 'escalate_complaint' THEN
    UPDATE public.complaints_complaints
       SET escalated_to_moderator = COALESCE((v_log.before_state->>'escalated_to_moderator')::boolean, false),
           escalated_at = NULLIF(v_log.before_state->>'escalated_at', '')::timestamptz,
           escalated_by = NULLIF(v_log.before_state->>'escalated_by', '')::uuid,
           escalation_note = v_log.before_state->>'escalation_note',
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
    UPDATE public.profiles_faculties
       SET merged_into_id = NULL,
           review_status = COALESCE(v_log.before_state->>'source_review_status', review_status)
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

    IF v_applied AND NULLIF(v_log.after_state->>'target_id', '') IS NOT NULL
       AND NULLIF(v_log.before_state->>'target_review_status', '') IS NOT NULL THEN
      UPDATE public.profiles_faculties
         SET review_status = v_log.before_state->>'target_review_status'
       WHERE id::text = v_log.after_state->>'target_id';
    END IF;

    IF v_applied AND jsonb_typeof(v_log.before_state->'moved_department_ids') = 'array' THEN
      SELECT ARRAY(
        SELECT jsonb_array_elements_text(v_log.before_state->'moved_department_ids')::uuid
      ) INTO v_moved_depts;
      IF array_length(v_moved_depts, 1) > 0 THEN
        UPDATE public.profiles_departments
           SET faculty_id = v_log.target_id::uuid
         WHERE id = ANY(v_moved_depts);
      END IF;
    END IF;

    IF v_applied AND jsonb_typeof(v_log.before_state->'moved_profile_ids') = 'array' THEN
      SELECT ARRAY(
        SELECT jsonb_array_elements_text(v_log.before_state->'moved_profile_ids')::uuid
      ) INTO v_moved_profiles;
      IF array_length(v_moved_profiles, 1) > 0 THEN
        UPDATE public.profiles_profiles
           SET faculty_id = v_log.target_id::uuid,
               updated_at = now()
         WHERE user_id = ANY(v_moved_profiles);
      END IF;
    END IF;

  ELSIF v_log.target_table = 'profiles_departments' AND v_log.action = 'merge_department' THEN
    UPDATE public.profiles_departments
       SET merged_into_id = NULL,
           review_status = COALESCE(v_log.before_state->>'source_review_status', review_status)
     WHERE id::text = v_log.target_id;
    v_applied := FOUND;

    IF v_applied AND NULLIF(v_log.after_state->>'target_id', '') IS NOT NULL
       AND NULLIF(v_log.before_state->>'target_review_status', '') IS NOT NULL THEN
      UPDATE public.profiles_departments
         SET review_status = v_log.before_state->>'target_review_status'
       WHERE id::text = v_log.after_state->>'target_id';
    END IF;

    IF v_applied AND jsonb_typeof(v_log.before_state->'moved_profile_ids') = 'array' THEN
      SELECT ARRAY(
        SELECT jsonb_array_elements_text(v_log.before_state->'moved_profile_ids')::uuid
      ) INTO v_moved_profiles;
      IF array_length(v_moved_profiles, 1) > 0 THEN
        UPDATE public.profiles_profiles
           SET department_id = v_log.target_id::uuid,
               updated_at = now()
         WHERE user_id = ANY(v_moved_profiles);
      END IF;
    END IF;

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

  -- When undoing a report resolution (hide_* or keep_*), reopen the resolved reports
  -- so they return to the moderation queue for fresh review.
  IF v_log.target_module = 'reports'
     AND v_log.after_state IS NOT NULL
     AND jsonb_typeof(v_log.after_state->'resolved_report_ids') = 'array' THEN
    SELECT ARRAY(
      SELECT jsonb_array_elements_text(v_log.after_state->'resolved_report_ids')::uuid
    ) INTO v_reopen_reports;
    IF array_length(v_reopen_reports, 1) > 0 THEN
      UPDATE public.reports_reports
         SET status = 'open',
             resolved_by = NULL,
             resolved_at = NULL
       WHERE id = ANY(v_reopen_reports);
    END IF;
  END IF;

  BEGIN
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
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This audit entry has already been undone.' USING ERRCODE = '22023';
  END;

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Rollback preview & execute (skip already-undone entries safely)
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
           OR u.note LIKE '%[log:' || l.id::text || ']%'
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
              OR u.note LIKE '%[log:' || l.id::text || ']%'
            )
       )
     ORDER BY l.created_at DESC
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
-- 3. Reversible complaints_admin_escalate (full before_state)
-- ----------------------------------------------------------------------------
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

  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id FOR UPDATE;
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
    jsonb_build_object(
      'escalated_to_moderator', v_row.escalated_to_moderator,
      'escalated_at', v_row.escalated_at,
      'escalated_by', v_row.escalated_by,
      'escalation_note', v_row.escalation_note
    ),
    jsonb_build_object('escalated_to_moderator', true),
    true,
    v_clean_note
  );

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. admin_resolve_report: record removal_source & resolved_report_ids for undo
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
  v_target_author_id uuid;
  v_notify_link text;
  v_was_hidden boolean := false;
  v_resolved_ids uuid[] := '{}'::uuid[];
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'reports') THEN
    RAISE EXCEPTION 'Not authorized to resolve reports.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'keep') THEN
    RAISE EXCEPTION 'Decision must be hide or keep.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_report FROM public.reports_reports WHERE id = p_report_id FOR UPDATE;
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
      'removed_reason', p.removed_reason,
      'removal_source', p.removal_source
    ) INTO v_target_author_id, v_was_hidden, v_before
      FROM public.feed_posts p WHERE p.id::text = v_report.target_id FOR UPDATE;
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
      'removed_reason', p.removed_reason, 'removal_source', p.removal_source, 'decision', p_decision
    ) INTO v_after FROM public.feed_posts p WHERE p.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'comment' THEN
    v_target_table := 'comments_comments';
    SELECT c.author_id, (c.removed_at IS NOT NULL), '/posts/' || c.post_id::text,
      jsonb_build_object(
        'removed_at', c.removed_at,
        'is_hidden_by_reports', c.is_hidden_by_reports,
        'removed_reason', c.removed_reason,
        'removal_source', c.removal_source
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.comments_comments c WHERE c.id::text = v_report.target_id FOR UPDATE;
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
      'removed_reason', c.removed_reason, 'removal_source', c.removal_source, 'decision', p_decision
    ) INTO v_after FROM public.comments_comments c WHERE c.id::text = v_report.target_id;

  ELSIF v_report.target_type = 'place' THEN
    v_target_table := 'places_places';
    SELECT pl.added_by, (pl.removed_at IS NOT NULL), '/places/' || pl.id::text,
      jsonb_build_object(
        'removed_at', pl.removed_at,
        'removed_reason', pl.removed_reason,
        'removal_source', pl.removal_source
      ) INTO v_target_author_id, v_was_hidden, v_notify_link, v_before
      FROM public.places_places pl WHERE pl.id::text = v_report.target_id FOR UPDATE;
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
      FROM public.places_reviews rv WHERE rv.id::text = v_report.target_id FOR UPDATE;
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
      FROM public.complaints_complaints cp WHERE cp.id::text = v_report.target_id FOR UPDATE;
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

  WITH updated AS (
    UPDATE public.reports_reports
       SET status = CASE WHEN p_decision = 'hide' THEN 'hidden' ELSE 'kept' END,
           resolved_by = v_uid,
           resolved_at = now()
     WHERE target_type = v_report.target_type
       AND target_id = v_report.target_id
       AND status = 'open'
    RETURNING id
  )
  SELECT COALESCE(array_agg(id), '{}'::uuid[]) INTO v_resolved_ids FROM updated;

  v_after := COALESCE(v_after, '{}'::jsonb) || jsonb_build_object(
    'resolved_report_ids', to_jsonb(v_resolved_ids)
  );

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

-- ----------------------------------------------------------------------------
-- 5. Fully reversible faculty/department merges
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
  v_moved_profiles uuid[] := '{}'::uuid[];
  v_moved_depts uuid[] := '{}'::uuid[];
BEGIN
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to merge faculties.' USING ERRCODE = '42501';
  END IF;

  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_faculties WHERE id = p_source_id FOR UPDATE;
  SELECT * INTO v_tgt FROM public.profiles_faculties WHERE id = p_target_id FOR UPDATE;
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

  WITH moved_p AS (
    UPDATE public.profiles_profiles
       SET faculty_id = p_target_id, updated_at = now()
     WHERE faculty_id = p_source_id
    RETURNING user_id
  )
  SELECT COALESCE(array_agg(user_id), '{}'::uuid[]), count(*)::integer
    INTO v_moved_profiles, v_moved
    FROM moved_p;

  WITH moved_d AS (
    UPDATE public.profiles_departments
       SET faculty_id = p_target_id
     WHERE faculty_id = p_source_id
    RETURNING id
  )
  SELECT COALESCE(array_agg(id), '{}'::uuid[])
    INTO v_moved_depts
    FROM moved_d;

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
    jsonb_build_object(
      'source_name', v_src.name,
      'merged_into_id', NULL,
      'source_review_status', v_src.review_status,
      'target_review_status', v_tgt.review_status,
      'moved_profile_ids', to_jsonb(v_moved_profiles),
      'moved_department_ids', to_jsonb(v_moved_depts)
    ),
    jsonb_build_object(
      'target_id', p_target_id,
      'target_name', v_tgt.name,
      'profiles_updated', v_moved
    ),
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
  v_moved_profiles uuid[] := '{}'::uuid[];
BEGIN
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'profiles') THEN
    RAISE EXCEPTION 'Not authorized to merge departments.' USING ERRCODE = '42501';
  END IF;

  IF p_source_id = p_target_id THEN
    RAISE EXCEPTION 'Source and target must be different.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_src FROM public.profiles_departments WHERE id = p_source_id FOR UPDATE;
  SELECT * INTO v_tgt FROM public.profiles_departments WHERE id = p_target_id FOR UPDATE;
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

  WITH moved_p AS (
    UPDATE public.profiles_profiles
       SET department_id = p_target_id, updated_at = now()
     WHERE department_id = p_source_id
    RETURNING user_id
  )
  SELECT COALESCE(array_agg(user_id), '{}'::uuid[]), count(*)::integer
    INTO v_moved_profiles, v_moved
    FROM moved_p;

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
    jsonb_build_object(
      'source_name', v_src.name,
      'merged_into_id', NULL,
      'source_review_status', v_src.review_status,
      'target_review_status', v_tgt.review_status,
      'moved_profile_ids', to_jsonb(v_moved_profiles)
    ),
    jsonb_build_object(
      'target_id', p_target_id,
      'target_name', v_tgt.name,
      'profiles_updated', v_moved
    ),
    true,
    NULL
  );

  RETURN v_moved;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Hardened admin_hide_disputed_notice (type='notice' + all-campus scope + lock)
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
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, 'feed') THEN
    RAISE EXCEPTION 'Not authorized to hide notices.' USING ERRCODE = '42501';
  END IF;

  IF v_reason NOT IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other') THEN
    RAISE EXCEPTION 'Pick a valid hide reason.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_post FROM public.feed_posts WHERE id = p_post_id FOR UPDATE;
  IF v_post.id IS NULL THEN
    RAISE EXCEPTION 'Notice not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_post.type <> 'notice' THEN
    RAISE EXCEPTION 'Only Notice posts can be hidden from the disputed notices queue.'
      USING ERRCODE = '22023';
  END IF;

  SELECT a.campus_id INTO v_campus
    FROM public.feed_post_audiences a
   WHERE a.post_id = v_post.id
   LIMIT 1;
  v_campus := COALESCE(v_campus, v_post.where_campus_id);

  IF NOT (
    public.core_is_moderator()
    OR public.admin_has_active_temp_grant('cross_campus_review')
    OR (
      NOT v_post.is_all_campuses
      AND EXISTS (
        SELECT 1
          FROM public.feed_post_audiences a
         WHERE a.post_id = v_post.id
           AND public.core_is_active_admin(a.campus_id, 'feed')
      )
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to hide this notice. All-campus notices require a moderator or cross-campus review grant.'
      USING ERRCODE = '42501';
  END IF;

  v_role := public.core_get_role(v_uid);
  v_before := jsonb_build_object(
    'removed_at', v_post.removed_at,
    'removed_reason', v_post.removed_reason,
    'removal_source', v_post.removal_source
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

-- ----------------------------------------------------------------------------
-- 7. Validated admin_request_temp_privilege (notify once on crossing cap)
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
  v_daily_limit integer := 3;
  v_weekly_limit integer := 20;
  v_daily_count integer := 0;
  v_weekly_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.core_is_active_admin(NULL, NULL) OR public.core_is_moderator() THEN
    RAISE EXCEPTION 'Only active admins can request temporary privileges.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_priv) < 2 OR char_length(v_clean_priv) > 80 THEN
    RAISE EXCEPTION 'Pick a valid temporary privilege.' USING ERRCODE = '22023';
  END IF;

  IF v_clean_priv IN (
    'manage_admins',
    'grant_permanent_role',
    'freeze_admin',
    'rollback_actions',
    'purge_deleted'
  ) THEN
    RAISE EXCEPTION 'That privilege cannot be requested temporarily.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_reason) < 5 OR char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'Provide a reason between 5 and 500 characters.' USING ERRCODE = '22023';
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

  IF v_daily_count = v_daily_limit OR v_weekly_count = v_weekly_limit THEN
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

REVOKE EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_preview_rollback_since(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderator_rollback_admin_since(uuid, timestamptz, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_admin_escalate(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_resolve_report(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_merge_faculties(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.profiles_merge_departments(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_preview_rollback_since(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_rollback_admin_since(uuid, timestamptz, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_admin_escalate(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_resolve_report(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_merge_faculties(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_merge_departments(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) TO authenticated;
