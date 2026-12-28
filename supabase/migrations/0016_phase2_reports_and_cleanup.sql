-- ============================================================================
-- StudentPulse — Phase 2: Reports Policy & Grouped Queue (0016_phase2_reports_and_cleanup.sql)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0015_security_and_notifications_polish.sql
--
-- DO NOT run against studentpulse-live without review.
-- Apply to studentpulse-dev first and verify with manual multi-account checks.
--
-- Changes (confirmed Phase 2 decisions):
--   1. Remove automatic 3-report hiding from reports_submit():
--        - Submitting a report NEVER sets is_hidden_by_reports = true.
--        - Validates reason and note length explicitly (ERRCODE '22023').
--        - Tracks whether caller already reported the target (already_reported).
--        - Keeps distinct open reporter count on feed_posts / comments_comments.
--        - Validates all 5 target types and blocks self-reporting (incl. places).
--   2. Deduplicate admin_list_open_reports() to return 1 row per target while
--      preserving its exact return signature for backward compatibility.
--   3. Add moderation_list_report_groups(p_status text DEFAULT 'open'):
--        - Shared grouped report queue for BOTH active reports-scoped Admins
--          AND Moderators (auth check strictly before querying protected data).
--        - Returns one entry per (target_type, target_id) with nested
--          individual_reports[] and previous_actions[] (no email/matric leaks
--          and no anonymous complaint author leaks).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. reports_submit(): no auto-hide, explicit duplicate detection, all 5 types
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
  v_clean_reason text := trim(COALESCE(p_reason, ''));
  v_clean_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_post_id uuid;
  v_author_id uuid;
  v_is_all_campuses boolean := false;
  v_derived_campus text;
  v_inserted_id uuid;
  v_already_reported boolean := false;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report content.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('reports') THEN
    RAISE EXCEPTION 'The reports module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_clean_id = '' OR char_length(v_clean_id) > 120 THEN
    RAISE EXCEPTION 'Invalid item reference.' USING ERRCODE = '22023';
  END IF;

  IF v_clean_reason NOT IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other') THEN
    RAISE EXCEPTION 'Pick a valid report reason.' USING ERRCODE = '22023';
  END IF;

  IF v_clean_note IS NOT NULL AND char_length(v_clean_note) > 300 THEN
    RAISE EXCEPTION 'Keep the note under 300 characters.' USING ERRCODE = '22023';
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
    v_clean_reason,
    v_clean_note
  )
  ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING
  RETURNING id INTO v_inserted_id;

  v_already_reported := (v_inserted_id IS NULL);

  SELECT count(DISTINCT reporter_id)::integer INTO v_count
    FROM public.reports_reports
   WHERE target_type = p_target_type
     AND target_id = v_clean_id
     AND status = 'open';

  -- Confirmed Phase 2 decision: NEVER auto-hide based on report count.
  -- Keep report_count updated for admin/moderator triage only.
  IF p_target_type = 'post' THEN
    UPDATE public.feed_posts
       SET report_count = v_count
     WHERE id::text = v_clean_id;
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.comments_comments
       SET report_count = v_count
     WHERE id::text = v_clean_id;
  END IF;

  RETURN jsonb_build_object(
    'report_count', v_count,
    'already_reported', v_already_reported,
    'auto_hidden', false
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. admin_list_open_reports(): deduplicated 1 row per target (backward-compat)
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
    grouped.report_id,
    grouped.target_type,
    grouped.target_id,
    grouped.campus_id,
    grouped.reason,
    grouped.note,
    grouped.reporter_count,
    grouped.preview_text,
    grouped.is_auto_hidden,
    grouped.created_at
  FROM (
    SELECT DISTINCT ON (r.target_type, r.target_id)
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
    WHERE public.core_current_user_id() IS NOT NULL
      AND public.core_is_active_admin(NULL, 'reports')
      AND r.status = 'open'
      AND r.target_type IN ('post', 'comment', 'place', 'review', 'complaint')
      AND public.admin_can_moderate_report_target(r.target_type, r.target_id, r.campus_id)
    ORDER BY r.target_type, r.target_id, r.created_at DESC
  ) AS grouped
  ORDER BY grouped.created_at DESC;
$$;

-- ----------------------------------------------------------------------------
-- 3. moderation_list_report_groups(): grouped queue with individual reports
--    and previous moderation actions for BOTH Admin and Moderator.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.moderation_list_report_groups(
  p_status text DEFAULT 'open'
)
RETURNS TABLE (
  latest_report_id uuid,
  target_type text,
  target_id text,
  campus_id text,
  latest_reason text,
  report_count integer,
  status text,
  preview_text text,
  is_hidden boolean,
  latest_reported_at timestamptz,
  individual_reports jsonb,
  previous_actions jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text := lower(trim(COALESCE(p_status, 'open')));
BEGIN
  -- Strict authorization check BEFORE querying any protected table.
  IF public.core_current_user_id() IS NULL
     OR NOT public.core_is_active_admin(NULL, 'reports') THEN
    RAISE EXCEPTION 'Not authorized to view reports.' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('open', 'kept', 'hidden', 'all') THEN
    RAISE EXCEPTION 'Invalid report status filter.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH scoped_reports AS (
    SELECT
      r.id,
      r.reporter_id,
      COALESCE(pr.display_name, 'Student') AS reporter_name,
      r.target_type,
      r.target_id,
      r.campus_id,
      r.reason,
      r.note,
      r.status,
      r.created_at
    FROM public.reports_reports r
    LEFT JOIN public.profiles_profiles pr ON pr.user_id = r.reporter_id
    WHERE r.target_type IN ('post', 'comment', 'place', 'review', 'complaint')
      AND (v_status = 'all' OR r.status = v_status)
      AND public.admin_can_moderate_report_target(r.target_type, r.target_id, r.campus_id)
  ),
  grouped_targets AS (
    SELECT DISTINCT ON (sr.target_type, sr.target_id)
      sr.id AS latest_report_id,
      sr.target_type,
      sr.target_id,
      sr.campus_id,
      sr.reason AS latest_reason,
      sr.status AS latest_status,
      sr.created_at AS latest_reported_at
    FROM scoped_reports sr
    ORDER BY sr.target_type, sr.target_id, sr.created_at DESC
  )
  SELECT
    gt.latest_report_id,
    gt.target_type,
    gt.target_id,
    gt.campus_id,
    gt.latest_reason,
    (
      SELECT count(DISTINCT sr2.reporter_id)::integer
        FROM scoped_reports sr2
       WHERE sr2.target_type = gt.target_type
         AND sr2.target_id = gt.target_id
    ) AS report_count,
    CASE
      WHEN EXISTS (
        SELECT 1
          FROM scoped_reports sr_open
         WHERE sr_open.target_type = gt.target_type
           AND sr_open.target_id = gt.target_id
           AND sr_open.status = 'open'
      ) THEN 'open'
      ELSE gt.latest_status
    END AS status,
    CASE
      WHEN gt.target_type = 'post' THEN (
        SELECT left(p.body, 180)
          FROM public.feed_posts p
         WHERE p.id::text = gt.target_id
      )
      WHEN gt.target_type = 'comment' THEN (
        SELECT left(c.body, 180)
          FROM public.comments_comments c
         WHERE c.id::text = gt.target_id
      )
      WHEN gt.target_type = 'place' THEN (
        SELECT left(pl.name || ' — ' || pl.spot, 180)
          FROM public.places_places pl
         WHERE pl.id::text = gt.target_id
      )
      WHEN gt.target_type = 'review' THEN (
        SELECT left(rv.rating::text || '★ — ' || rv.comment, 180)
          FROM public.places_reviews rv
         WHERE rv.id::text = gt.target_id
      )
      WHEN gt.target_type = 'complaint' THEN (
        SELECT left(cp.category || ' — ' || cp.body, 180)
          FROM public.complaints_complaints cp
         WHERE cp.id::text = gt.target_id
      )
      ELSE NULL
    END AS preview_text,
    CASE
      WHEN gt.target_type = 'post' THEN COALESCE((
        SELECT (p.removed_at IS NOT NULL OR p.is_hidden_by_reports = true)
          FROM public.feed_posts p
         WHERE p.id::text = gt.target_id
      ), false)
      WHEN gt.target_type = 'comment' THEN COALESCE((
        SELECT (c.removed_at IS NOT NULL OR c.is_hidden_by_reports = true)
          FROM public.comments_comments c
         WHERE c.id::text = gt.target_id
      ), false)
      WHEN gt.target_type = 'place' THEN COALESCE((
        SELECT (pl.removed_at IS NOT NULL)
          FROM public.places_places pl
         WHERE pl.id::text = gt.target_id
      ), false)
      WHEN gt.target_type = 'review' THEN COALESCE((
        SELECT (rv.removed_at IS NOT NULL)
          FROM public.places_reviews rv
         WHERE rv.id::text = gt.target_id
      ), false)
      WHEN gt.target_type = 'complaint' THEN COALESCE((
        SELECT (cp.removed_at IS NOT NULL)
          FROM public.complaints_complaints cp
         WHERE cp.id::text = gt.target_id
      ), false)
      ELSE false
    END AS is_hidden,
    gt.latest_reported_at,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'report_id', sr_ind.id,
          'reporter_id', sr_ind.reporter_id,
          'reporter_name', sr_ind.reporter_name,
          'reason', sr_ind.reason,
          'note', sr_ind.note,
          'status', sr_ind.status,
          'created_at', sr_ind.created_at
        )
        ORDER BY sr_ind.created_at DESC
      )
        FROM scoped_reports sr_ind
       WHERE sr_ind.target_type = gt.target_type
         AND sr_ind.target_id = gt.target_id
    ), '[]'::jsonb) AS individual_reports,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'log_id', act.id,
          'actor_name', act.actor_name,
          'actor_role', act.actor_role,
          'action', act.action,
          'note', act.note,
          'created_at', act.created_at
        )
        ORDER BY act.created_at DESC
      )
      FROM (
        SELECT
          l.id,
          COALESCE(lp.display_name, 'System') AS actor_name,
          l.actor_role,
          l.action,
          l.note,
          l.created_at
        FROM public.core_audit_log l
        LEFT JOIN public.profiles_profiles lp ON lp.user_id = l.actor_id
        WHERE l.target_id = gt.target_id
          AND l.target_table = CASE gt.target_type
            WHEN 'post' THEN 'feed_posts'
            WHEN 'comment' THEN 'comments_comments'
            WHEN 'place' THEN 'places_places'
            WHEN 'review' THEN 'places_reviews'
            WHEN 'complaint' THEN 'complaints_complaints'
            ELSE ''
          END
          -- Exclude sensitive author-identity lookups from the shared report queue.
          AND l.action NOT IN ('view_anonymous_complaint_author', 'view_private_contact')
        ORDER BY l.created_at DESC
        LIMIT 10
      ) AS act
    ), '[]'::jsonb) AS previous_actions
  FROM grouped_targets gt
  ORDER BY gt.latest_reported_at DESC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Least-privilege EXECUTE grants
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_open_reports() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderation_list_report_groups(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_open_reports() TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderation_list_report_groups(text) TO authenticated;
