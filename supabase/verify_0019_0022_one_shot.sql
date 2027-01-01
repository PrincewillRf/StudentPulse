-- ============================================================================
-- StudentPulse — ONE-SHOT verification for 0019 → 0022 (read-only)
-- File: supabase/verify_0019_0022_one_shot.sql
--
-- Run this whole script in the Supabase SQL Editor (studentpulse-dev).
-- It returns a SINGLE result table (check / detail / ok). Paste it back.
-- `ok = true` means that item is correctly in place.
-- ============================================================================

WITH f AS (
  SELECT p.oid, p.proname, p.prosecdef,
         EXISTS (SELECT 1 FROM unnest(p.proconfig) c
                   WHERE c LIKE 'search_path=%') AS pinned
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
),
trg AS (
  SELECT count(*)::int AS n
  FROM information_schema.triggers
  WHERE trigger_schema = 'public'
    AND trigger_name LIKE 'trg_%_rate_%'
),
rls AS (
  SELECT count(*)::int AS n
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relrowsecurity
    AND c.relname IN ('feed_posts','comments_comments','reports_reports',
                      'complaints_complaints','places_reviews','transport_votes',
                      'feed_votes','profiles_profiles','core_audit_log')
),
mtbl AS (
  SELECT count(*)::int AS n
  FROM (VALUES ('messages_threads'), ('messages_messages'),
               ('messages_blocks'), ('messages_thread_reports')) v(t)
  WHERE to_regclass('public.' || v.t) IS NOT NULL
)
SELECT check_item, detail, ok FROM (

  SELECT '01 · 0019 moderation queue function'::text AS check_item,
         CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'complaints_list_for_moderation')
              THEN 'found' ELSE 'MISSING — apply 0019' END::text AS detail,
         EXISTS (SELECT 1 FROM f WHERE proname = 'complaints_list_for_moderation') AS ok

  UNION ALL
  SELECT '02 · 0020 messages send function',
         CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'messages_send_message')
              THEN 'found' ELSE 'MISSING — apply 0020' END,
         EXISTS (SELECT 1 FROM f WHERE proname = 'messages_send_message')

  UNION ALL
  SELECT '03 · 0020 messages tables (4)',
         (SELECT n FROM mtbl)::text || ' / 4',
         (SELECT n FROM mtbl) = 4

  UNION ALL
  SELECT '04 · 0021 rate-limit function (definer + pinned)',
         CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'core_enforce_insert_rate_limit'
                            AND prosecdef AND pinned)
              THEN 'found · SECURITY DEFINER · search_path pinned'
              ELSE 'MISSING / misconfigured — apply 0021' END,
         EXISTS (SELECT 1 FROM f WHERE proname = 'core_enforce_insert_rate_limit'
                  AND prosecdef AND pinned)

  UNION ALL
  SELECT '05 · 0021 rate-limit triggers (8)',
         (SELECT n FROM trg)::text || ' / 8',
         (SELECT n FROM trg) >= 8

  UNION ALL
  SELECT '06 · 0022 erasure function (definer + pinned)',
         CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'profiles_prepare_identity_erasure'
                            AND prosecdef AND pinned)
              THEN 'found · SECURITY DEFINER · search_path pinned'
              ELSE 'MISSING / misconfigured — apply 0022' END,
         EXISTS (SELECT 1 FROM f WHERE proname = 'profiles_prepare_identity_erasure'
                  AND prosecdef AND pinned)

  UNION ALL
  SELECT '07 · 0022 erasure blocked from anon',
         CASE WHEN EXISTS (SELECT 1 FROM f WHERE proname = 'profiles_prepare_identity_erasure')
              THEN 'anon EXECUTE = ' || COALESCE(
                     (SELECT has_function_privilege('anon', p.oid, 'EXECUTE')::text
                        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                       WHERE n.nspname='public' AND p.proname='profiles_prepare_identity_erasure'
                       LIMIT 1), '?')
              ELSE 'function missing' END,
         EXISTS (SELECT 1 FROM f
                  WHERE proname = 'profiles_prepare_identity_erasure'
                    AND NOT has_function_privilege('anon', f.oid, 'EXECUTE'))

  UNION ALL
  SELECT '08 · core_get_role blocked from anon',
         'anon EXECUTE = ' || COALESCE(
           (SELECT has_function_privilege('anon', p.oid, 'EXECUTE')::text
              FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname='public' AND p.proname='core_get_role' LIMIT 1), '?'),
         EXISTS (SELECT 1 FROM f
                  WHERE proname = 'core_get_role'
                    AND NOT has_function_privilege('anon', f.oid, 'EXECUTE'))

  UNION ALL
  SELECT '09 · public read views readable by anon (3)',
         'feed=' || has_table_privilege('anon','public.feed_public_posts','SELECT') ||
         ' complaints=' || has_table_privilege('anon','public.complaints_public_list','SELECT') ||
         ' directory=' || has_table_privilege('anon','public.profiles_public_directory','SELECT'),
         has_table_privilege('anon','public.feed_public_posts','SELECT')
           AND has_table_privilege('anon','public.complaints_public_list','SELECT')
           AND has_table_privilege('anon','public.profiles_public_directory','SELECT')

  UNION ALL
  SELECT '10 · RLS enabled on key tenant tables (9)',
         (SELECT n FROM rls)::text || ' / 9',
         (SELECT n FROM rls) = 9

  UNION ALL
  SELECT '11 · messages module switched OFF',
         COALESCE((SELECT is_enabled::text FROM public.core_modules WHERE id = 'messages'),
                  'row missing'),
         COALESCE((SELECT is_enabled FROM public.core_modules WHERE id = 'messages'), true) = false

) checks
ORDER BY check_item;
