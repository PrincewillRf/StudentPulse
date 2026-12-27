-- ============================================================================
-- StudentPulse — Read-only verification for 0011_complaints.sql
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'complaints_%'
ORDER BY tablename;

SELECT
  has_table_privilege('anon', 'public.complaints_complaints', 'SELECT') AS anon_read_raw_should_be_true_but_rls_blocks,
  has_table_privilege('anon', 'public.complaints_public_list', 'SELECT') AS guest_read_public_view_should_be_true,
  has_table_privilege('authenticated', 'public.complaints_complaints', 'INSERT') AS auth_direct_insert_should_be_false,
  has_table_privilege('authenticated', 'public.complaints_complaints', 'DELETE') AS auth_delete_should_be_false,
  has_function_privilege('anon', 'public.complaints_moderator_view_author(uuid,text)', 'EXECUTE') AS anon_view_author_should_be_false;
