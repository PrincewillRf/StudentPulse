-- ============================================================================
-- StudentPulse — Read-only verification for 0012_follow.sql
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'follow_%'
ORDER BY tablename;

SELECT
  has_table_privilege('authenticated', 'public.follow_follows', 'INSERT') AS auth_direct_insert_should_be_false,
  has_table_privilege('authenticated', 'public.follow_notifications', 'INSERT') AS auth_direct_insert_notif_should_be_false,
  has_function_privilege(
    'authenticated',
    'public.follow_create_notification(uuid,text,text,text,text)',
    'EXECUTE'
  ) AS auth_create_notif_should_be_false,
  has_function_privilege(
    'anon',
    'public.follow_toggle(text,text,text)',
    'EXECUTE'
  ) AS anon_toggle_should_be_false;
