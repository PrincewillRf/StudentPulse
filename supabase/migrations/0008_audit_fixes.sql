-- ============================================================================
-- StudentPulse — Pre-Pilot Audit & Isolation Fixes (0008_audit_fixes.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0007_transport.sql
--
-- Fixes confirmed by owner (26 Dec 2026):
--   1. [HIGH] Prevent forged campus_id in reports:
--      - reports_submit() derives campus_id directly from the real target
--        post/comment (NULL when is_all_campuses = true), validates the target
--        exists and is not already removed, and blocks self-reporting.
--      - admin_list_open_reports() and admin_resolve_report() authorize
--        against the target post/comment's REAL audience campuses instead of
--        trusting r.campus_id.
--      - Per owner decision #1: single-campus admins remain allowed to act on
--        All-campuses items (moderators can undo changes in Step 8).
--   2. [HIGH] Close direct INSERT/UPDATE bypasses:
--      - Revoke direct INSERT/UPDATE on reports_reports (must use RPCs).
--      - Revoke direct UPDATE on transport_fare_complaints (must use audited RPC).
--      - Revoke direct UPDATE on profiles_faculties / profiles_departments
--        (must use audited rename/merge RPCs).
--      - Tighten feed_posts_insert_own and comments_insert_own WITH CHECKs.
--      - Tighten feed_post_audiences_insert_own to require non-removed post.
--   3. [HIGH/MEDIUM] Lock core_write_audit_log() so only SECURITY DEFINER RPCs
--      can write audit entries (prevents admins from forging fake log rows).
--   4. [MEDIUM] Scope comments_read_policy by post audience + 14d/21d windows.
--   5. [MEDIUM] Enforce core_modules.is_enabled in core_is_active_admin() and
--      key write RPCs (moderators retain access to govern & re-enable modules).
--   6. [MEDIUM] Add audited transport_set_fare_complaint_visibility() RPC so
--      moderators can undo transport complaint hides (owner decision #2).
--   7. [LOW] Lock system columns on core_temp_grants inserts and
--      profiles_profiles updates; split transport_routes_moderator_write FOR ALL
--      into explicit INSERT / UPDATE policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Module on/off helper + enforce in core_is_active_admin()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.core_is_module_enabled(p_module_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT m.is_enabled FROM public.core_modules m WHERE m.id = p_module_id),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.core_is_module_enabled(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.core_is_module_enabled(text) TO anon, authenticated;

-- Re-define core_is_active_admin to respect core_modules.is_enabled for admins.
-- Moderators always retain governance access so they can turn modules back ON.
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
    WHEN p_module_id IS NOT NULL AND NOT public.core_is_module_enabled(p_module_id) THEN false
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

-- ----------------------------------------------------------------------------
-- 2. Lock core_write_audit_log() to internal SECURITY DEFINER RPCs only
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.core_write_audit_log(
  text, text, text, text, text, jsonb, jsonb, boolean, text
) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Lock down core_temp_grants_admin_insert system columns
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "core_temp_grants_admin_insert" ON public.core_temp_grants;
CREATE POLICY "core_temp_grants_admin_insert"
  ON public.core_temp_grants FOR INSERT
  TO authenticated
  WITH CHECK (
    admin_id = public.core_current_user_id()
    AND status = 'pending'
    AND duration_hours IS NULL
    AND expires_at IS NULL
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND review_note IS NULL
    AND public.core_is_active_admin(NULL, NULL)
    AND NOT public.core_is_moderator()
  );

-- ----------------------------------------------------------------------------
-- 4. Protect system columns on profiles_profiles + enforce audited RPCs on
--    profiles_faculties / profiles_departments
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_protect_system_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
       OR NEW.last_active_at IS DISTINCT FROM OLD.last_active_at
       OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'System profile fields cannot be modified directly.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_system_cols ON public.profiles_profiles;
CREATE TRIGGER trg_profiles_protect_system_cols
  BEFORE UPDATE ON public.profiles_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_protect_system_columns();

DROP POLICY IF EXISTS "profiles_faculties_admin_update" ON public.profiles_faculties;
DROP POLICY IF EXISTS "profiles_departments_admin_update" ON public.profiles_departments;
REVOKE UPDATE ON public.profiles_faculties, public.profiles_departments
  FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Tighten feed_posts & feed_post_audiences direct INSERT + enforce module switch
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "feed_posts_insert_own" ON public.feed_posts;
CREATE POLICY "feed_posts_insert_own"
  ON public.feed_posts FOR INSERT
  TO authenticated
  WITH CHECK (
    public.core_is_module_enabled('feed')
    AND author_id = public.core_current_user_id()
    AND report_count = 0
    AND is_hidden_by_reports = false
    AND removed_at IS NULL
    AND removed_by IS NULL
    AND removed_reason IS NULL
    AND removal_source IS NULL
  );

CREATE OR REPLACE FUNCTION public.feed_is_active_post_author(p_post_id uuid)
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
       AND p.removed_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.feed_is_active_post_author(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.feed_is_active_post_author(uuid) TO authenticated;

DROP POLICY IF EXISTS "feed_post_audiences_insert_own" ON public.feed_post_audiences;
CREATE POLICY "feed_post_audiences_insert_own"
  ON public.feed_post_audiences FOR INSERT
  TO authenticated
  WITH CHECK (
    public.core_is_module_enabled('feed')
    AND public.feed_is_active_post_author(feed_post_audiences.post_id)
  );

-- Enforce feed module switch in feed_create_post and feed_cast_notice_vote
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

  IF NOT public.core_is_module_enabled('feed') THEN
    RAISE EXCEPTION 'The feed module is currently switched off.'
      USING ERRCODE = 'P0001';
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

  IF NOT public.core_is_module_enabled('feed') THEN
    RAISE EXCEPTION 'The feed module is currently switched off.'
      USING ERRCODE = 'P0001';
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
-- 6. Scope comments_read_policy by post audience + 14d/21d author-delete window
--    and tighten comments_insert_own
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comments_admin_can_view(
  p_post_id uuid,
  p_removal_source text,
  p_removed_at timestamptz
)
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
         (
           public.core_is_moderator()
           AND (
             p_removal_source IS DISTINCT FROM 'author_delete'
             OR p_removed_at >= (now() - interval '21 days')
           )
         )
         OR (
           public.core_is_active_admin(NULL, 'comments')
           AND (
             p_removal_source IS DISTINCT FROM 'author_delete'
             OR p_removed_at >= (now() - interval '14 days')
           )
           AND (
             p.is_all_campuses = true
             OR EXISTS (
               SELECT 1
                 FROM public.feed_post_audiences a
                WHERE a.post_id = p.id
                  AND public.core_is_active_admin(a.campus_id, 'comments')
             )
           )
         )
       )
  );
$$;

REVOKE ALL ON FUNCTION public.comments_admin_can_view(uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.comments_admin_can_view(uuid, text, timestamptz) TO anon, authenticated;

DROP POLICY IF EXISTS "comments_read_policy" ON public.comments_comments;
CREATE POLICY "comments_read_policy"
  ON public.comments_comments FOR SELECT
  TO anon, authenticated
  USING (
    (removed_at IS NULL AND is_hidden_by_reports = false)
    OR (author_id = public.core_current_user_id() AND removal_source IS DISTINCT FROM 'author_delete')
    OR public.comments_admin_can_view(
      comments_comments.post_id,
      comments_comments.removal_source,
      comments_comments.removed_at
    )
  );

DROP POLICY IF EXISTS "comments_insert_own" ON public.comments_comments;
CREATE POLICY "comments_insert_own"
  ON public.comments_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    public.core_is_module_enabled('comments')
    AND author_id = public.core_current_user_id()
    AND hidden_by_poster = false
    AND hidden_by_poster_at IS NULL
    AND report_count = 0
    AND is_hidden_by_reports = false
    AND removed_at IS NULL
    AND removed_by IS NULL
    AND removed_reason IS NULL
    AND removal_source IS NULL
    AND EXISTS (
      SELECT 1
        FROM public.feed_posts p
       WHERE p.id = comments_comments.post_id
         AND p.removed_at IS NULL
         AND p.is_hidden_by_reports = false
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Fix reports_reports: real target campus derivation, target check,
--    block self-reporting, close direct INSERT/UPDATE bypasses
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reports_insert_own" ON public.reports_reports;
DROP POLICY IF EXISTS "reports_admin_update" ON public.reports_reports;
REVOKE INSERT, UPDATE ON public.reports_reports FROM anon, authenticated;

-- Helper: can the current caller (moderator or scoped reports admin) access
-- a report target based on the target's ACTUAL campus audience?
-- Per owner decision #1: single-campus admins CAN access is_all_campuses posts
-- (moderators can undo changes in Step 8).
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
    ELSE (
      p_fallback_campus_id IS NULL
      OR public.core_is_active_admin(p_fallback_campus_id, 'reports')
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.admin_can_moderate_report_target(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_can_moderate_report_target(text, text, text) TO authenticated;

-- Update SELECT policy on reports_reports to check real target audience too.
DROP POLICY IF EXISTS "reports_read_own_or_admin" ON public.reports_reports;
CREATE POLICY "reports_read_own_or_admin"
  ON public.reports_reports FOR SELECT
  TO authenticated
  USING (
    reporter_id = public.core_current_user_id()
    OR public.admin_can_moderate_report_target(
      reports_reports.target_type,
      reports_reports.target_id,
      reports_reports.campus_id
    )
  );

-- Re-define reports_submit() to derive real campus_id, validate target exists,
-- block self-reporting, and enforce the reports module switch.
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
  ELSE
    -- Future modules (place/review/complaint) will plug in their target lookup.
    v_derived_campus := NULLIF(trim(COALESCE(p_campus_id, '')), '');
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

-- Re-define admin_list_open_reports() and admin_resolve_report() to authorize
-- against the REAL target audience (never trusting r.campus_id).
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
    AND public.admin_can_moderate_report_target(r.target_type, r.target_id, r.campus_id)
  ORDER BY r.created_at DESC;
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
    RAISE EXCEPTION 'Target type not supported yet.' USING ERRCODE = '22023';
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
-- 8. Transport: explicit policies + module switch + audited hide/restore RPC
--    Per owner decision #2: transport admins act across all 6 routes through
--    this audited RPC so moderators can undo changes in Step 8.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "transport_routes_moderator_write" ON public.transport_routes;
CREATE POLICY "transport_routes_moderator_insert"
  ON public.transport_routes FOR INSERT
  TO authenticated
  WITH CHECK (public.core_is_moderator());

CREATE POLICY "transport_routes_moderator_update"
  ON public.transport_routes FOR UPDATE
  TO authenticated
  USING (public.core_is_moderator())
  WITH CHECK (public.core_is_moderator());

DROP POLICY IF EXISTS "transport_complaints_admin_update" ON public.transport_fare_complaints;
REVOKE UPDATE ON public.transport_fare_complaints FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.transport_cast_fare_vote(
  p_route_id text,
  p_amount_naira integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  v_route_exists boolean := false;
  v_vote_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to vote on fares.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('transport') THEN
    RAISE EXCEPTION 'The transport module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_amount_naira IS NULL OR p_amount_naira < 50 OR p_amount_naira > 50000 THEN
    RAISE EXCEPTION 'Enter a valid fare between ₦50 and ₦50,000.'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transport_routes
     WHERE id = trim(p_route_id) AND is_active = true
  ) INTO v_route_exists;

  IF NOT v_route_exists THEN
    RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.transport_votes
     WHERE route_id = trim(p_route_id)
       AND user_id = v_uid
       AND vote_date = v_today
  ) THEN
    RAISE EXCEPTION 'You already voted on this route today. You can vote again tomorrow.'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.transport_votes (route_id, user_id, amount_naira, vote_date)
  VALUES (trim(p_route_id), v_uid, p_amount_naira, v_today)
  RETURNING id INTO v_vote_id;

  RETURN jsonb_build_object(
    'vote_id', v_vote_id,
    'route_id', trim(p_route_id),
    'amount_naira', p_amount_naira,
    'vote_date', v_today
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.transport_submit_fare_complaint(
  p_route_id text,
  p_amount_charged integer,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_note text := trim(COALESCE(p_note, ''));
  v_route_exists boolean := false;
  v_complaint_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report a fare complaint.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('transport') THEN
    RAISE EXCEPTION 'The transport module is currently switched off.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_amount_charged IS NULL OR p_amount_charged < 50 OR p_amount_charged > 50000 THEN
    RAISE EXCEPTION 'Enter a valid amount charged between ₦50 and ₦50,000.'
      USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_note) < 5 OR char_length(v_clean_note) > 400 THEN
    RAISE EXCEPTION 'Describe what happened (5 to 400 characters).'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transport_routes
     WHERE id = trim(p_route_id) AND is_active = true
  ) INTO v_route_exists;

  IF NOT v_route_exists THEN
    RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.transport_fare_complaints (
    route_id, author_id, amount_charged, note
  )
  VALUES (trim(p_route_id), v_uid, p_amount_charged, v_clean_note)
  RETURNING id INTO v_complaint_id;

  RETURN v_complaint_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transport_set_fare_complaint_visibility(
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
  v_role text;
  v_row public.transport_fare_complaints%ROWTYPE;
  v_clean_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
  v_source text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'transport')
  ) THEN
    RAISE EXCEPTION 'Not authorized to moderate transport complaints.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'restore') THEN
    RAISE EXCEPTION 'Decision must be hide or restore.' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'hide' AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Provide a reason when hiding a fare complaint.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
    FROM public.transport_fare_complaints
   WHERE id = p_complaint_id;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Fare complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  v_role := public.core_get_role(v_uid);
  v_source := CASE WHEN v_role = 'moderator' THEN 'moderator_hide' ELSE 'admin_hide' END;

  v_before := jsonb_build_object(
    'removed_at', v_row.removed_at,
    'removed_by', v_row.removed_by,
    'removed_reason', v_row.removed_reason,
    'removal_source', v_row.removal_source
  );

  IF p_decision = 'hide' THEN
    UPDATE public.transport_fare_complaints
       SET removed_at = now(),
           removed_by = v_uid,
           removed_reason = v_clean_reason,
           removal_source = v_source
     WHERE id = p_complaint_id;
  ELSE
    UPDATE public.transport_fare_complaints
       SET removed_at = NULL,
           removed_by = NULL,
           removed_reason = NULL,
           removal_source = NULL
     WHERE id = p_complaint_id;
  END IF;

  SELECT jsonb_build_object(
    'removed_at', c.removed_at,
    'removed_by', c.removed_by,
    'removed_reason', c.removed_reason,
    'removal_source', c.removal_source,
    'decision', p_decision
  ) INTO v_after
    FROM public.transport_fare_complaints c
   WHERE c.id = p_complaint_id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_decision = 'hide' THEN 'hide_fare_complaint' ELSE 'restore_fare_complaint' END,
    'transport',
    'transport_fare_complaints',
    p_complaint_id::text,
    NULL,
    v_before,
    v_after,
    true,
    v_clean_reason
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.transport_set_fare_complaint_visibility(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transport_set_fare_complaint_visibility(uuid, text, text) TO authenticated;
