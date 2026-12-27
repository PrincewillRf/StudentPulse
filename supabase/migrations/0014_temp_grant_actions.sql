-- ============================================================================
-- StudentPulse — Active Temp Grant Actions (0014_temp_grant_actions.sql)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Depends on: 0001_core_structure.sql .. 0013_admin_mod_full_wiring.sql
--
-- Rules (StudentPulseDes.md Part 1 & 4):
--   - An admin NEVER sets another user's password; the privilege is ONLY to
--     send that user a password reset link.
--   - Every use of a temporary grant is checked inside Postgres for:
--       * active admin scope (not frozen, not expired)
--       * approved grant in core_temp_grants with expires_at > now()
--   - Emails already sent cannot be undone, so the audit entry is recorded
--     with is_reversible = false.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_has_active_temp_grant(
  p_privilege text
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
    WHEN NOT public.core_is_active_admin(NULL, NULL) THEN false
    ELSE EXISTS (
      SELECT 1
        FROM public.core_temp_grants g
       WHERE g.admin_id = public.core_current_user_id()
         AND g.privilege = trim(COALESCE(p_privilege, ''))
         AND g.status = 'approved'
         AND g.expires_at IS NOT NULL
         AND g.expires_at > now()
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_authorize_password_reset_link(
  p_target_email text
)
RETURNS boolean
LANGUAGE plpgsql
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

  PERFORM public.core_write_audit_log(
    'send_password_reset_link',
    'admin',
    'auth.users',
    v_clean_email,
    NULL,
    NULL,
    jsonb_build_object('action', 'password_reset_email_requested'),
    false,
    'Sent password reset link using temporary privilege grant (cannot be undone)'
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_has_active_temp_grant(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_authorize_password_reset_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_has_active_temp_grant(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_authorize_password_reset_link(text) TO authenticated;
