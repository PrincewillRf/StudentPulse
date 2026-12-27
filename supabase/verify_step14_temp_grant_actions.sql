-- ============================================================================
-- StudentPulse — Verification Script for Migration 0014 (Temp Grant Actions)
-- Run in DEV Supabase SQL Editor ONLY (never against LIVE).
-- Read-only checks; does NOT modify data.
-- ============================================================================

-- 1. Confirm both 0014 RPCs exist with SECURITY DEFINER and pinned search_path.
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'admin_has_active_temp_grant',
    'admin_authorize_password_reset_link'
  )
ORDER BY p.proname;

-- 2. Confirm PUBLIC and anon CANNOT execute 0014 RPCs (only authenticated).
SELECT
  p.proname AS function_name,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'admin_has_active_temp_grant',
    'admin_authorize_password_reset_link'
  )
ORDER BY p.proname;

-- 3. Confirm core_temp_grants forbidden-privilege CHECK constraint exists.
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.core_temp_grants'::regclass
  AND contype = 'c';

-- 4. Confirm active approved grant counts (metadata only; no PII).
SELECT status, privilege, count(*) AS total
FROM public.core_temp_grants
GROUP BY status, privilege
ORDER BY status, privilege;
