-- ============================================================================
-- StudentPulse — Step 5b Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm RLS is enabled on feed_votes.
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename = 'feed_votes';

-- 2. Confirm vote counts view exists and shows aggregate counts only.
SELECT column_name
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name = 'feed_notice_vote_counts'
 ORDER BY ordinal_position;

-- 3. Confirm direct INSERT/UPDATE/DELETE are revoked for authenticated users
--    (all writes must go through feed_cast_notice_vote RPC).
SELECT privilege_type
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public'
   AND table_name = 'feed_votes'
   AND grantee = 'authenticated';
