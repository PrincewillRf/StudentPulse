-- ============================================================================
-- StudentPulse — Read-only verification for 0013_admin_mod_full_wiring.sql
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

SELECT
  p.proname,
  p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec_should_be_false
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'admin_can_moderate_report_target',
    'admin_list_open_reports',
    'admin_resolve_report',
    'admin_request_temp_privilege',
    'moderator_list_escalated_complaints',
    'moderator_undo_audit_action',
    'moderator_preview_rollback_since',
    'moderator_rollback_admin_since',
    'moderator_preview_purge_old_content',
    'moderator_purge_old_content'
  )
ORDER BY p.proname;
