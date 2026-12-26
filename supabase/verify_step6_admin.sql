-- ============================================================================
-- StudentPulse — Step 6 Verification Checklist (run in DEV Supabase SQL Editor)
-- Never run tests against LIVE.
-- ============================================================================

-- 1. Confirm all 5 admin RPCs exist and are executable only by authenticated.
SELECT routine_name, security_type
  FROM information_schema.routines
 WHERE routine_schema = 'public'
   AND routine_name LIKE 'admin\_%' ESCAPE '\'
 ORDER BY routine_name;

-- 2. Confirm a student cannot read open reports or execute admin_resolve_report.
-- 3. Confirm every admin hide/keep/rename/merge writes a row to core_audit_log.
SELECT action, target_module, target_table, campus_id, before_state, after_state, created_at
  FROM public.core_audit_log
 ORDER BY created_at DESC
 LIMIT 20;
