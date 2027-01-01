-- ============================================================================
-- StudentPulse — pgTAP security / RLS / migration-contract suite
-- File: supabase/tests/01_security_rls.sql
--
-- Runs automatically with:  supabase test db
-- (the migration-check GitHub workflow starts a local Supabase stack, replays
--  every migration with `supabase db reset`, then runs this file).
--
-- These are CATALOG and PRIVILEGE assertions. They do not need a logged-in
-- JWT and never mutate business data. Full multi-account behaviour (two
-- students + admin + moderator) is still covered by the manual checklist and
-- the verify_*.sql scripts, because JWT/role emulation is environment-specific.
-- ============================================================================

BEGIN;

SELECT plan(26);

-- ---------------------------------------------------------------------------
-- 1. Row Level Security is enabled on every tenant table that holds user data
-- ---------------------------------------------------------------------------
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'profiles_profiles'),
          'RLS enabled on profiles_profiles');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'feed_posts'),
          'RLS enabled on feed_posts');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'comments_comments'),
          'RLS enabled on comments_comments');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'reports_reports'),
          'RLS enabled on reports_reports');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'complaints_complaints'),
          'RLS enabled on complaints_complaints');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'places_places'),
          'RLS enabled on places_places');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'places_reviews'),
          'RLS enabled on places_reviews');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'transport_votes'),
          'RLS enabled on transport_votes');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'feed_votes'),
          'RLS enabled on feed_votes');
SELECT ok((SELECT c.relrowsecurity
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = 'core_audit_log'),
          'RLS enabled on core_audit_log');

-- ---------------------------------------------------------------------------
-- 2. Public read views exist and remain readable by the anon role
-- ---------------------------------------------------------------------------
SELECT ok(to_regclass('public.feed_public_posts') IS NOT NULL,
          'feed_public_posts view exists');
SELECT ok(to_regclass('public.complaints_public_list') IS NOT NULL,
          'complaints_public_list view exists');
SELECT ok(to_regclass('public.profiles_public_directory') IS NOT NULL,
          'profiles_public_directory view exists');

SELECT ok(has_table_privilege('anon', 'public.feed_public_posts', 'SELECT'),
          'anon can read feed_public_posts');
SELECT ok(has_table_privilege('anon', 'public.complaints_public_list', 'SELECT'),
          'anon can read complaints_public_list');

-- ---------------------------------------------------------------------------
-- 3. Core role lookup is not callable by anon
-- ---------------------------------------------------------------------------
SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = 'core_get_role'),
          'core_get_role(uuid) exists');
SELECT ok(NOT has_function_privilege('anon', 'public.core_get_role(uuid)', 'EXECUTE'),
          'anon cannot EXECUTE core_get_role(uuid)');

-- ---------------------------------------------------------------------------
-- 4. Safe account erasure (migration 0022)
-- ---------------------------------------------------------------------------
SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname = 'profiles_prepare_identity_erasure'
              AND p.prosecdef
              AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg
                           WHERE cfg LIKE 'search_path=%')),
          'erasure RPC is SECURITY DEFINER with pinned search_path');

SELECT ok(NOT has_function_privilege(
                'anon',
                'public.profiles_prepare_identity_erasure(uuid)',
                'EXECUTE'),
          'anon cannot EXECUTE profiles_prepare_identity_erasure(uuid)');

-- Auth-before-lookup: with no JWT the wrapper returns NULL -> 42501.
CREATE TEMP TABLE IF NOT EXISTS _erasure_probe (state text);
DO $$
BEGIN
  PERFORM public.profiles_prepare_identity_erasure(
    '00000000-0000-0000-0000-000000000000'::uuid);
  INSERT INTO _erasure_probe(state) VALUES ('no_throw');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO _erasure_probe(state) VALUES (SQLSTATE);
END $$;
SELECT ok((SELECT state FROM _erasure_probe LIMIT 1) = '42501',
          'erasure RPC rejects an unauthenticated caller with 42501');

SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname = 'profiles_prepare_identity_erasure'
              AND pg_get_functiondef(p.oid) ILIKE '%UPDATE public.feed_posts%'),
          'erasure RPC retains feed_posts by reassigning author_id');

-- ---------------------------------------------------------------------------
-- 5. Abuse rate-limit triggers (migration 0021)
-- ---------------------------------------------------------------------------
SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname = 'core_enforce_insert_rate_limit'
              AND p.prosecdef
              AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg
                           WHERE cfg LIKE 'search_path=%')),
          'rate-limit trigger fn is SECURITY DEFINER with pinned search_path');

SELECT ok((SELECT count(*) FROM information_schema.triggers
            WHERE trigger_schema = 'public'
              AND trigger_name LIKE 'trg_%_rate_%') >= 8,
          'at least 8 rate-limit triggers are installed');

-- ---------------------------------------------------------------------------
-- 6. Parallel changeset objects (0019 complaints queue, 0020 Yarn messages)
-- ---------------------------------------------------------------------------
SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname = 'complaints_list_for_moderation'),
          '0019 complaints_list_for_moderation exists');

SELECT ok(EXISTS(
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname = 'messages_send_message'),
          '0020 messages_send_message exists');

SELECT ok(to_regclass('public.messages_messages') IS NOT NULL,
          '0020 messages_messages table exists');

SELECT * FROM finish();

ROLLBACK;
