-- ============================================================================
-- Read-only verification script for migrations 0017 & 0018
-- Run in Supabase Dashboard -> studentpulse-dev (itsaklrnwybsyjfkdfja) -> SQL Editor
-- AFTER running 0017_phase4_business_rules.sql and 0018_phase5_undo_and_notifications.sql.
-- Safe: SELECT statements only (modifies zero data).
-- ============================================================================

-- 1. Confirm trigger, unique partial index, and vote-change check constraints
SELECT 'trigger: trg_feed_posts_enforce_edit_window' AS check_name,
       EXISTS (
         SELECT 1 FROM pg_trigger
          WHERE tgname = 'trg_feed_posts_enforce_edit_window'
            AND tgrelid = 'public.feed_posts'::regclass
       ) AS passed
UNION ALL
SELECT 'index: idx_core_audit_log_unique_undone_log_id',
       EXISTS (
         SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public'
            AND indexname = 'idx_core_audit_log_unique_undone_log_id'
       )
UNION ALL
SELECT 'constraint: chk_feed_votes_changes_today_range',
       EXISTS (
         SELECT 1 FROM pg_constraint
          WHERE conname = 'chk_feed_votes_changes_today_range'
       )
UNION ALL
SELECT 'constraint: chk_transport_votes_changes_today_range',
       EXISTS (
         SELECT 1 FROM pg_constraint
          WHERE conname = 'chk_transport_votes_changes_today_range'
       );

-- 2. Confirm SECURITY DEFINER, empty search_path, and anon EXECUTE revoked
WITH target_fns(fn_sig) AS (
  VALUES
    ('public.feed_edit_own_post(uuid,text)'),
    ('public.feed_cast_notice_vote(uuid,text)'),
    ('public.transport_cast_fare_vote(text,integer)'),
    ('public.moderator_undo_audit_action(uuid,text)'),
    ('public.moderator_preview_rollback_since(uuid,timestamp with time zone)'),
    ('public.moderator_rollback_admin_since(uuid,timestamp with time zone,text)'),
    ('public.complaints_admin_escalate(uuid,text)'),
    ('public.admin_resolve_report(uuid,text,text)'),
    ('public.profiles_merge_faculties(uuid,uuid)'),
    ('public.profiles_merge_departments(uuid,uuid)'),
    ('public.admin_hide_disputed_notice(uuid,text)'),
    ('public.admin_request_temp_privilege(text,text)')
)
SELECT t.fn_sig,
       p.prosecdef AS is_security_definer,
       (p.proconfig @> ARRAY['search_path=""']) AS has_empty_search_path,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute_should_be_false,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_execute_should_be_true
  FROM target_fns t
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(t.fn_sig)
 ORDER BY t.fn_sig;

-- 3. Confirm key logic guards are present inside deployed function bodies
SELECT 'feed_edit_own_post checks module switch' AS check_name,
       pg_get_functiondef('public.feed_edit_own_post(uuid,text)'::regprocedure) LIKE '%core_is_module_enabled%' AS passed
UNION ALL
SELECT 'feed_cast_notice_vote checks module switch',
       pg_get_functiondef('public.feed_cast_notice_vote(uuid,text)'::regprocedure) LIKE '%core_is_module_enabled%'
UNION ALL
SELECT 'transport_cast_fare_vote checks module switch',
       pg_get_functiondef('public.transport_cast_fare_vote(text,integer)'::regprocedure) LIKE '%core_is_module_enabled%'
UNION ALL
SELECT 'feed_enforce_edit_window guards audience cols',
       pg_get_functiondef('public.feed_enforce_edit_window()'::regprocedure) LIKE '%is_all_campuses%'
UNION ALL
SELECT 'admin_hide_disputed_notice requires type=notice',
       pg_get_functiondef('public.admin_hide_disputed_notice(uuid,text)'::regprocedure) LIKE '%type <> ''notice''%'
UNION ALL
SELECT 'moderator_undo_audit_action handles escalate_complaint',
       pg_get_functiondef('public.moderator_undo_audit_action(uuid,text)'::regprocedure) LIKE '%escalate_complaint%'
UNION ALL
SELECT 'moderator_undo_audit_action reopens resolved_report_ids',
       pg_get_functiondef('public.moderator_undo_audit_action(uuid,text)'::regprocedure) LIKE '%resolved_report_ids%'
UNION ALL
SELECT 'moderator_rollback_admin_since skips already undone',
       pg_get_functiondef('public.moderator_rollback_admin_since(uuid,timestamp with time zone,text)'::regprocedure) LIKE '%NOT EXISTS%';
