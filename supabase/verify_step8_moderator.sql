-- ============================================================================
-- StudentPulse — Read-only verification for 0009_moderator_actions.sql
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

SELECT
  p.proname,
  p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec_should_be_false
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname LIKE 'moderator_%'
ORDER BY p.proname;
