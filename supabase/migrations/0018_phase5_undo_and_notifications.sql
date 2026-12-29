-- ============================================================================
-- Migration 0018: Phase 5 — Double-Undo Race Hardening & Notification Dedup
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
--   2. [MEDIUM] Notification duplicate prevention:
--      - Locks target row FOR UPDATE in admin_hide_disputed_notice so
--        concurrent hides cannot both see removed_at IS NULL and double-notify.
--      - Changes admin_request_temp_privilege limit notification check from >=
--        to = so admins are notified once upon crossing the cap.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_core_audit_log_unique_undone_log_id
  ON public.core_audit_log ((after_state->>'undone_log_id'))
  WHERE action LIKE 'undo_%'
    AND (after_state->>'undone_log_id') IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 1. Race-safe moderator_undo_audit_action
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
-- 2. Serialize concurrent hides in admin_hide_disputed_notice (no dup notify)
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
-- 3. Notify once on crossing temp-grant request cap (not repeatedly)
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
REVOKE EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) TO authenticated;
