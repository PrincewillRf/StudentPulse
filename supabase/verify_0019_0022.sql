-- ============================================================================
-- StudentPulse — Post-apply verification for migrations 0019 → 0022
-- File: supabase/verify_0019_0022.sql
--
-- HOW TO USE
--   1. Apply 0019, 0020, 0021, 0022 IN ORDER to studentpulse-dev only
--      (Supabase Dashboard → SQL Editor, one file at a time, or the CLI).
--   2. Paste this whole script into the SQL Editor and Run.
--   3. Every query should return the expected value noted in the comment.
--
-- This script is READ-ONLY (catalog/privilege checks); it creates no data.
-- ============================================================================

-- 1) New functions exist -----------------------------------------------------
SELECT p.proname,
       p.prosecdef AS security_definer,
       EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
         AS search_path_pinned
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'complaints_list_for_moderation',          -- 0019
    'messages_send_message',                    -- 0020
    'core_enforce_insert_rate_limit',           -- 0021
    'profiles_prepare_identity_erasure'         -- 0022
  )
ORDER BY p.proname;
-- EXPECT: 4 rows; security_definer = true and search_path_pinned = true for all.

-- 2) New tables from the messages module -------------------------------------
SELECT c.relname
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('messages_threads', 'messages_messages',
                     'messages_blocks', 'messages_thread_reports')
ORDER BY c.relname;
-- EXPECT: 4 rows.

-- 3) Rate-limit triggers (0021) ---------------------------------------------
SELECT event_object_table AS table_name, trigger_name
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND trigger_name LIKE 'trg_%_rate_%'
ORDER BY event_object_table, trigger_name;
-- EXPECT: 8 rows (feed x2, comments x2, reports, complaints, fare_complaints, reviews).

-- 4) Sensitive functions are NOT callable by anon ----------------------------
SELECT 'core_get_role(uuid)' AS fn,
       has_function_privilege('anon', 'public.core_get_role(uuid)', 'EXECUTE') AS anon_can_execute
UNION ALL
SELECT 'profiles_prepare_identity_erasure(uuid)',
       has_function_privilege('anon', 'public.profiles_prepare_identity_erasure(uuid)', 'EXECUTE')
UNION ALL
SELECT 'core_enforce_insert_rate_limit()',
       has_function_privilege('anon', 'public.core_enforce_insert_rate_limit()', 'EXECUTE');
-- EXPECT: anon_can_execute = false for all three.

-- 5) Public read views remain readable by anon ------------------------------
SELECT v.view_name,
       has_table_privilege('anon', format('public.%I', v.view_name), 'SELECT') AS anon_can_select
FROM (VALUES ('feed_public_posts'),
             ('complaints_public_list'),
             ('profiles_public_directory')) AS v(view_name);
-- EXPECT: true for all three.

-- 6) RLS still enabled on the key tenant tables ------------------------------
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('feed_posts', 'comments_comments', 'reports_reports',
                    'complaints_complaints', 'places_reviews', 'transport_votes',
                    'feed_votes', 'profiles_profiles', 'core_audit_log')
ORDER BY c.relname;
-- EXPECT: rls_enabled = true for all 9.

-- 7) Messages module stays switched OFF (product rule) -----------------------
SELECT id, is_enabled
FROM public.core_modules
WHERE id = 'messages';
-- EXPECT: is_enabled = false.

-- 8) Optional live throttle test (run as an authenticated test student) ------
-- Inserting 6 posts within 10 minutes via the normal app/RPC should cause the
-- 6th to fail with SQLSTATE P0001 and a "too quickly" message. Do this with a
-- throwaway account, then delete the test posts. Do NOT run against live.
