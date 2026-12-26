-- ============================================================================
-- StudentPulse — Step 3 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm RLS is enabled on all 4 profiles_* tables (expect 4 rows, all true).
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename LIKE 'profiles\_%' ESCAPE '\'
 ORDER BY tablename;

-- 2. Confirm public directory view exists and does NOT include matric_number or email.
SELECT column_name
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name = 'profiles_public_directory'
 ORDER BY ordinal_position;

-- 3. Confirm normalization helper matches TypeScript behavior.
SELECT
  public.profiles_normalize_name('  Computer   Science! ') AS norm_cs,
  public.profiles_normalize_name('Comp. Sci.') AS norm_comp;

-- 4. Confirm hard DELETE on profiles_profiles is blocked for authenticated users.
-- (Must fail with permission denied when tested under an authenticated role.)
