-- ============================================================================
-- StudentPulse — Step 2 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm all 4 campuses exist.
SELECT id, label, institution_id, dot_color_hex, is_active
  FROM public.core_campuses
 ORDER BY sort_order;

-- 2. Confirm all 12 modules exist and 'messages' is switched OFF (false).
SELECT id, label, is_enabled, permission_slot
  FROM public.core_modules
 ORDER BY sort_order;

-- 3. Confirm RLS is enabled on every core_* table (expect 6 rows, all true).
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename LIKE 'core\_%' ESCAPE '\'
 ORDER BY tablename;

-- 4. Confirm audit log is immutable (must raise an exception and roll back).
-- Run manually to verify:
--   DELETE FROM public.core_audit_log;
--   UPDATE public.core_audit_log SET action = 'tampered';

-- 5. Confirm forbidden temp privileges are blocked by CHECK constraint:
--   INSERT INTO public.core_temp_grants (admin_id, privilege, reason)
--   VALUES (auth.uid(), 'manage_admins', 'Should fail immediately');

-- 6. Promote YOUR OWN dev account to moderator (replace the email first!):
--   UPDATE public.core_roles
--      SET role = 'moderator', updated_at = now()
--    WHERE user_id = (SELECT id FROM auth.users WHERE email = 'your-dev-email@example.com');
