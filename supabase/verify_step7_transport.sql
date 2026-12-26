-- ============================================================================
-- StudentPulse — Step 7 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm all 6 inter-campus routes exist.
SELECT id, label, from_campus_id, to_campus_id, sort_order
  FROM public.transport_routes
 ORDER BY sort_order;

-- 2. Confirm RLS is enabled on all 3 transport_* tables (expect 3 rows, true).
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename LIKE 'transport\_%' ESCAPE '\'
 ORDER BY tablename;

-- 3. Confirm transport_public_votes does NOT expose user_id.
SELECT column_name
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name = 'transport_public_votes'
 ORDER BY ordinal_position;

-- 4. Confirm direct INSERT/UPDATE/DELETE are revoked on transport_votes.
SELECT privilege_type
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public'
   AND table_name = 'transport_votes'
   AND grantee = 'authenticated';
