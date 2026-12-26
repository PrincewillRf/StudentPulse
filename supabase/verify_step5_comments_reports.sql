-- ============================================================================
-- StudentPulse — Step 5 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm RLS is enabled on comments_comments and reports_reports.
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename IN ('comments_comments', 'reports_reports')
 ORDER BY tablename;

-- 2. Confirm unique rule prevents duplicate reports by same user on same item.
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname = 'public'
   AND tablename = 'reports_reports';

-- 3. Confirm hard DELETE fails for authenticated role on both tables.
