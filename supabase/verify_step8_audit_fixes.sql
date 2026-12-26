-- ============================================================================
-- StudentPulse — Read-only verification for 0008_audit_fixes.sql
-- Run in Supabase SQL Editor AFTER applying 0008_audit_fixes.sql.
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

-- 1. Confirm core_write_audit_log is NO LONGER executable by anon/authenticated.
SELECT
  has_function_privilege(
    'authenticated',
    'public.core_write_audit_log(text,text,text,text,text,jsonb,jsonb,boolean,text)',
    'EXECUTE'
  ) AS auth_can_call_audit_log_should_be_false,
  has_function_privilege(
    'anon',
    'public.core_write_audit_log(text,text,text,text,text,jsonb,jsonb,boolean,text)',
    'EXECUTE'
  ) AS anon_can_call_audit_log_should_be_false;

-- 2. Confirm direct INSERT/UPDATE bypasses are revoked.
SELECT
  has_table_privilege('authenticated', 'public.reports_reports', 'INSERT') AS auth_insert_reports_should_be_false,
  has_table_privilege('authenticated', 'public.reports_reports', 'UPDATE') AS auth_update_reports_should_be_false,
  has_table_privilege('authenticated', 'public.transport_fare_complaints', 'UPDATE') AS auth_update_fare_complaints_should_be_false,
  has_table_privilege('authenticated', 'public.profiles_faculties', 'UPDATE') AS auth_update_faculties_should_be_false,
  has_table_privilege('authenticated', 'public.profiles_departments', 'UPDATE') AS auth_update_depts_should_be_false;

-- 3. Confirm new helper & RPC functions exist and pin search_path = ''.
SELECT
  p.proname,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'core_is_module_enabled',
    'comments_admin_can_view',
    'admin_can_moderate_report_target',
    'feed_is_active_post_author',
    'profiles_protect_system_columns',
    'transport_set_fare_complaint_visibility'
  )
ORDER BY p.proname;

-- 4. Confirm active policies on tightened tables.
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'core_temp_grants',
    'profiles_faculties',
    'profiles_departments',
    'feed_posts',
    'feed_post_audiences',
    'comments_comments',
    'reports_reports',
    'transport_routes',
    'transport_fare_complaints'
  )
ORDER BY tablename, policyname;
