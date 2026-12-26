-- ============================================================================
-- StudentPulse — Step 4 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm RLS is enabled on both feed_* tables (expect 2 rows, all true).
SELECT tablename, rowsecurity
  FROM pg_tables
 WHERE schemaname = 'public'
   AND tablename LIKE 'feed\_%' ESCAPE '\'
 ORDER BY tablename;

-- 2. Confirm feed_public_posts view exists and masks lost_contact for anon.
SELECT column_name
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name = 'feed_public_posts'
 ORDER BY ordinal_position;

-- 3. Confirm author-delete RPC refuses unauthenticated callers.
-- 4. Confirm hard DELETE on feed_posts fails for authenticated users.
