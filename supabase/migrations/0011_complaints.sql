-- ============================================================================
-- StudentPulse — Step 10: Complaints Module Migration (0011_complaints.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0008_audit_fixes.sql
--
-- Rules (StudentPulseDes.md Part 3, Step 10):
--   - Two lists on /complaints:
--       * Fares: owned by transport module (read via fetchFareComplaints()).
--       * General: Transport, Hostel, Facilities, Other (owned here).
--   - +1 support sorting: highest +1 rises to the top.
--   - Optional anonymity: "Post as: My name / Anonymous".
--     * Anonymous hides author_id from guests, students, AND admins!
--     * Direct SELECT on complaints_complaints is restricted to the author
--       and moderators; everyone else reads complaints_public_list view where
--       author_id is masked to NULL when is_anonymous = true.
--     * Moderators can view an anonymous author ONLY through
--       complaints_moderator_view_author(), which permanently logs every view
--       in core_audit_log.
--   - Admins can set status ('open', 'looking_at', 'resolved') and tap
--     "Ask moderator to act" (escalated_to_moderator = true). Both are audited.
--   - Hard DELETE is revoked for anon and authenticated (soft delete only).
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. complaints_complaints (private author_id; public reads use safe view)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.complaints_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (
    category IN ('Transport', 'Hostel', 'Facilities', 'Other')
  ),
  campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 5 AND 600),
  is_anonymous boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'looking_at', 'resolved')),
  escalated_to_moderator boolean NOT NULL DEFAULT false,
  escalated_at timestamptz,
  escalated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  escalation_note text CHECK (
    escalation_note IS NULL OR char_length(trim(escalation_note)) <= 300
  ),
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_complaints_campus_status
  ON public.complaints_complaints (campus_id, status, created_at DESC)
  WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_complaints_escalated
  ON public.complaints_complaints (escalated_to_moderator, created_at DESC)
  WHERE removed_at IS NULL AND escalated_to_moderator = true;

-- ----------------------------------------------------------------------------
-- 2. complaints_plusones (+1 support, one per student per complaint)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.complaints_plusones (
  complaint_id uuid NOT NULL REFERENCES public.complaints_complaints(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (complaint_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_complaints_plusones_complaint
  ON public.complaints_plusones (complaint_id);

-- ----------------------------------------------------------------------------
-- 3. Safe public view (masks author_id when is_anonymous = true)
--    Always filters out soft-deleted complaints.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.complaints_public_list
WITH (security_invoker = false)
AS
SELECT
  c.id,
  c.institution_id,
  CASE WHEN c.is_anonymous THEN NULL ELSE c.author_id END AS public_author_id,
  c.category,
  c.campus_id,
  c.body,
  c.is_anonymous,
  c.status,
  c.escalated_to_moderator,
  c.created_at,
  c.updated_at,
  (
    SELECT count(*)::integer
      FROM public.complaints_plusones p
     WHERE p.complaint_id = c.id
  ) AS plusone_count
FROM public.complaints_complaints c
WHERE c.removed_at IS NULL;

REVOKE ALL ON public.complaints_public_list FROM PUBLIC;
GRANT SELECT ON public.complaints_public_list TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPCs (strict search_path, module switch, audit logging)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complaints_create(
  p_category text,
  p_campus_id text,
  p_body text,
  p_is_anonymous boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_clean_body text := trim(COALESCE(p_body, ''));
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to post a complaint.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('complaints') THEN
    RAISE EXCEPTION 'The complaints module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_category NOT IN ('Transport', 'Hostel', 'Facilities', 'Other') THEN
    RAISE EXCEPTION 'Pick a valid complaint category.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_body) < 5 OR char_length(v_clean_body) > 600 THEN
    RAISE EXCEPTION 'Describe the problem (5 to 600 characters).' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.core_campuses WHERE id = p_campus_id AND is_active = true) THEN
    RAISE EXCEPTION 'Pick a valid campus.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.complaints_complaints (
    author_id, category, campus_id, body, is_anonymous
  )
  VALUES (
    v_uid, p_category, p_campus_id, v_clean_body, COALESCE(p_is_anonymous, false)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.complaints_toggle_plusone(
  p_complaint_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_has_voted boolean := false;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to support a complaint.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('complaints') THEN
    RAISE EXCEPTION 'The complaints module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.complaints_complaints
     WHERE id = p_complaint_id AND removed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.complaints_plusones
     WHERE complaint_id = p_complaint_id AND user_id = v_uid
  ) THEN
    DELETE FROM public.complaints_plusones
     WHERE complaint_id = p_complaint_id AND user_id = v_uid;
    v_has_voted := false;
  ELSE
    INSERT INTO public.complaints_plusones (complaint_id, user_id)
    VALUES (p_complaint_id, v_uid)
    ON CONFLICT (complaint_id, user_id) DO NOTHING;
    v_has_voted := true;
  END IF;

  SELECT count(*)::integer INTO v_count
    FROM public.complaints_plusones
   WHERE complaint_id = p_complaint_id;

  RETURN jsonb_build_object(
    'complaint_id', p_complaint_id,
    'has_plusone', v_has_voted,
    'plusone_count', v_count
  );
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
  v_row public.complaints_complaints%ROWTYPE;
BEGIN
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

-- Moderator-only logged lookup of an anonymous complaint's author identity.
CREATE OR REPLACE FUNCTION public.complaints_moderator_view_author(
  p_complaint_id uuid,
  p_reason text
)
RETURNS TABLE (
  complaint_id uuid,
  author_id uuid,
  display_name text,
  email text,
  is_anonymous boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_reason text := trim(COALESCE(p_reason, ''));
  v_row public.complaints_complaints%ROWTYPE;
BEGIN
  IF NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Moderator role required.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'Provide a reason (at least 5 characters) to view complaint author.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.core_write_audit_log(
    'view_anonymous_complaint_author',
    'complaints',
    'complaints_complaints',
    p_complaint_id::text,
    v_row.campus_id,
    NULL,
    jsonb_build_object('is_anonymous', v_row.is_anonymous, 'fields_viewed', jsonb_build_array('author_id', 'display_name', 'email')),
    false,
    v_clean_reason
  );

  RETURN QUERY
  SELECT
    c.id AS complaint_id,
    c.author_id,
    COALESCE(p.display_name, 'Student') AS display_name,
    u.email::text AS email,
    c.is_anonymous
  FROM public.complaints_complaints c
  LEFT JOIN public.profiles_profiles p ON p.user_id = c.author_id
  LEFT JOIN auth.users u ON u.id = c.author_id
  WHERE c.id = p_complaint_id;
END;
$$;

-- Audited hide/restore RPC for admins (hide) and moderators (hide/restore).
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
  SELECT * INTO v_row FROM public.complaints_complaints WHERE id = p_complaint_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'restore' AND NOT public.core_is_moderator() THEN
    RAISE EXCEPTION 'Only moderators can restore hidden complaints.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('hide', 'restore') THEN
    RAISE EXCEPTION 'Decision must be hide or restore.' USING ERRCODE = '22023';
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

  RETURN true;
END;
$$;

-- Least-privilege execution grants
REVOKE ALL ON FUNCTION public.complaints_create(text, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complaints_toggle_plusone(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complaints_admin_set_status(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complaints_admin_escalate(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complaints_moderator_view_author(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complaints_set_visibility(uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.complaints_create(text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_toggle_plusone(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_admin_set_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_admin_escalate(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_moderator_view_author(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaints_set_visibility(uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.complaints_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints_plusones ENABLE ROW LEVEL SECURITY;

-- Direct SELECT on complaints_complaints is strictly own row or moderator,
-- so admins and other users CANNOT leak author_id of anonymous complaints.
DROP POLICY IF EXISTS "complaints_read_own_or_mod" ON public.complaints_complaints;
CREATE POLICY "complaints_read_own_or_mod"
  ON public.complaints_complaints FOR SELECT
  TO authenticated
  USING (
    author_id = public.core_current_user_id()
    OR public.core_is_moderator()
  );

-- Users see ONLY their own +1 markers; totals come from complaints_public_list.
DROP POLICY IF EXISTS "complaints_plusones_read_own" ON public.complaints_plusones;
CREATE POLICY "complaints_plusones_read_own"
  ON public.complaints_plusones FOR SELECT
  TO authenticated
  USING (user_id = public.core_current_user_id());

-- All writes must pass through the parameterized SECURITY DEFINER RPCs above.
REVOKE INSERT, UPDATE, DELETE ON public.complaints_complaints, public.complaints_plusones
  FROM anon, authenticated;
