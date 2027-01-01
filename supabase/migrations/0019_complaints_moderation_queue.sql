-- ============================================================================
-- Migration 0019: Hidden Complaints Moderation Queue & Restore Controls
-- ============================================================================
-- Apply on studentpulse-dev ONLY (never studentpulse-live).
-- Idempotent: safe to re-run.
--
-- Adds / hardens:
--   1. complaints_list_for_moderation():
--      - Allows active scoped admins (complaints module) and moderators to view
--        BOTH hidden (removed_at IS NOT NULL) and visible general complaints in
--        their assigned campus scope.
--      - NEVER exposes author_id for anonymous complaints (returns NULL as
--        public_author_id). Moderators still use the permanently audited
--        complaints_moderator_view_author() RPC when investigating an author.
--      - Orders hidden items first so Undo / Keep hidden reviews stand out.
--   2. complaints_set_visibility():
--      - Auth-before-lookup + FOR UPDATE lock to prevent concurrent races.
--      - Moderators can hide or restore any complaint.
--      - Active scoped admins can hide visible complaints in their campus and
--        module scope, AND restore complaints hidden by an admin
--        (removal_source = 'admin_hide'). Admin actions cannot restore
--        moderator_hide or author_delete rows.
--      - Every hide/restore writes a reversible core_audit_log entry with full
--        before_state/after_state (including removed_by) so moderators can
--        always inspect and undo admin actions from the Audit log.
--   3. transport_set_fare_complaint_visibility():
--      - Same auth-before-lookup, FOR UPDATE lock, and removal_source guard
--        (admins can hide or restore admin_hide fare complaints; moderators can
--        restore any hidden fare complaint and undo any admin action).
--      - Notifies the author privately on visible -> hidden and hidden ->
--        visible transitions.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Safe scoped read RPC for general complaints (visible + hidden)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complaints_list_for_moderation()
RETURNS TABLE (
  id uuid,
  public_author_id uuid,
  category text,
  campus_id text,
  body text,
  is_anonymous boolean,
  status text,
  escalated_to_moderator boolean,
  escalation_note text,
  plusone_count integer,
  removed_at timestamptz,
  removed_reason text,
  removal_source text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
BEGIN
  IF v_uid IS NULL OR NOT (
    public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'complaints')
  ) THEN
    RAISE EXCEPTION 'Not authorized to view complaints moderation queue.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    CASE WHEN c.is_anonymous THEN NULL ELSE c.author_id END AS public_author_id,
    c.category,
    c.campus_id,
    c.body,
    c.is_anonymous,
    c.status,
    c.escalated_to_moderator,
    c.escalation_note,
    (
      SELECT count(*)::integer
        FROM public.complaints_plusones p
       WHERE p.complaint_id = c.id
    ) AS plusone_count,
    c.removed_at,
    c.removed_reason,
    c.removal_source,
    c.created_at,
    c.updated_at
  FROM public.complaints_complaints c
  WHERE public.core_is_moderator()
     OR public.core_is_active_admin(c.campus_id, 'complaints')
  ORDER BY
    (c.removed_at IS NULL) ASC,
    c.escalated_to_moderator DESC,
    COALESCE(c.removed_at, c.created_at) DESC
  LIMIT 100;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Audited hide/restore RPC for general complaints
-- ----------------------------------------------------------------------------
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
  v_is_mod boolean := public.core_is_moderator();
  v_actor_role text;
  v_row public.complaints_complaints%ROWTYPE;
  v_clean_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
BEGIN
  -- Authorize BEFORE querying row existence.
  IF v_uid IS NULL OR NOT (
    v_is_mod OR public.core_is_active_admin(NULL, 'complaints')
  ) THEN
    RAISE EXCEPTION 'Not authorized to moderate complaints.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'restore') THEN
    RAISE EXCEPTION 'Decision must be hide or restore.' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'hide' AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Provide a reason when hiding a complaint.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
    FROM public.complaints_complaints
   WHERE id = p_complaint_id
   FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (v_is_mod OR public.core_is_active_admin(v_row.campus_id, 'complaints')) THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  IF p_decision = 'restore' AND NOT v_is_mod THEN
    IF v_row.removal_source = 'moderator_hide' THEN
      RAISE EXCEPTION 'Only moderators can restore complaints hidden by a moderator.'
        USING ERRCODE = '42501';
    END IF;
    IF v_row.removal_source = 'author_delete' THEN
      RAISE EXCEPTION 'Only moderators can restore complaints deleted by the author.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_actor_role := public.core_get_role(v_uid);
  v_before := jsonb_build_object(
    'removed_at', v_row.removed_at,
    'removed_by', v_row.removed_by,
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
    'removed_by', c.removed_by,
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

  IF p_decision = 'hide' AND v_row.removed_at IS NULL AND v_row.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_row.author_id,
      'report',
      'Your complaint was hidden',
      'A campus admin or moderator hid your complaint. Reason: ' || v_clean_reason || '.',
      '/me/complaints'
    );
  ELSIF p_decision = 'restore' AND v_row.removed_at IS NOT NULL AND v_row.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_row.author_id,
      'report',
      'Your complaint is visible again',
      'A campus admin or moderator restored your complaint.',
      '/complaints'
    );
  END IF;

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Hardened hide/restore RPC for fare complaints (matches general complaints)
-- ----------------------------------------------------------------------------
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
  v_is_mod boolean := public.core_is_moderator();
  v_role text;
  v_row public.transport_fare_complaints%ROWTYPE;
  v_clean_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
  v_source text;
BEGIN
  IF v_uid IS NULL OR NOT (
    v_is_mod OR public.core_is_active_admin(NULL, 'transport')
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
   WHERE id = p_complaint_id
   FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Fare complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'restore' AND NOT v_is_mod THEN
    IF v_row.removal_source = 'moderator_hide' THEN
      RAISE EXCEPTION 'Only moderators can restore fare complaints hidden by a moderator.'
        USING ERRCODE = '42501';
    END IF;
    IF v_row.removal_source = 'author_delete' THEN
      RAISE EXCEPTION 'Only moderators can restore fare complaints deleted by the author.'
        USING ERRCODE = '42501';
    END IF;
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

  IF p_decision = 'hide' AND v_row.removed_at IS NULL AND v_row.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_row.author_id,
      'report',
      'Your fare complaint was hidden',
      'A campus admin or moderator hid your fare complaint. Reason: ' || v_clean_reason || '.',
      '/transport/' || v_row.route_id
    );
  ELSIF p_decision = 'restore' AND v_row.removed_at IS NOT NULL AND v_row.author_id IS NOT NULL THEN
    PERFORM public.follow_create_notification(
      v_row.author_id,
      'report',
      'Your fare complaint is visible again',
      'A campus admin or moderator restored your fare complaint.',
      '/transport/' || v_row.route_id
    );
  END IF;

  RETURN true;
END;
$$;

-- Least-privilege execution grants
REVOKE EXECUTE ON FUNCTION public.complaints_list_for_moderation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complaints_set_visibility(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.transport_set_fare_complaint_visibility(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.complaints_list_for_moderation() TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_set_visibility(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transport_set_fare_complaint_visibility(uuid, text, text) TO authenticated;
