-- ============================================================================
-- StudentPulse — Verification Script for Migration 0015 (Security & Polish)
-- Run in DEV Supabase SQL Editor ONLY (never against LIVE) AFTER applying 0015.
-- Read-only checks; does NOT modify data.
-- ============================================================================

-- 1. Confirm messages module is disabled (OFF) in v1.
SELECT id, is_enabled, updated_at
FROM public.core_modules
WHERE id = 'messages';

-- 2. Confirm NO non-public RPC is executable by anon.
--    Expected result: 0 rows.
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prorettype <> 'trigger'::regtype
  AND p.proname NOT IN (
    'core_current_user_id',
    'core_is_module_enabled',
    'core_is_moderator',
    'core_is_active_admin',
    'feed_can_view_post',
    'feed_admin_in_post_audience',
    'comments_admin_can_view',
    'places_normalize_name',
    'profiles_normalize_name'
  )
  AND (
    p.proname LIKE 'core_%'
    OR p.proname LIKE 'profiles_%'
    OR p.proname LIKE 'feed_%'
    OR p.proname LIKE 'comments_%'
    OR p.proname LIKE 'reports_%'
    OR p.proname LIKE 'admin_%'
    OR p.proname LIKE 'transport_%'
    OR p.proname LIKE 'moderator_%'
    OR p.proname LIKE 'places_%'
    OR p.proname LIKE 'complaints_%'
    OR p.proname LIKE 'follow_%'
  )
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY p.proname;

-- 3. Confirm internal helpers remain revoked from authenticated too.
--    Expected: auth_can_exec = false for both.
SELECT
  p.proname AS function_name,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('core_write_audit_log', 'follow_create_notification')
ORDER BY p.proname;

-- 4. Confirm new post-send password-reset audit RPC exists with pinned search_path.
SELECT
  p.proname,
  p.prosecdef,
  p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'admin_authorize_password_reset_link',
    'admin_log_password_reset_link_outcome'
  )
ORDER BY p.proname;

-- 5. Confirm all modified functions check search_path = ''.
SELECT
  p.proname,
  p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'comments_toggle_hide_by_poster',
    'comments_delete_own',
    'places_admin_set_verified',
    'complaints_admin_set_status',
    'complaints_admin_escalate',
    'complaints_set_visibility',
    'admin_can_moderate_report_target',
    'admin_rename_faculty',
    'admin_rename_department',
    'profiles_merge_faculties',
    'profiles_merge_departments',
    'moderator_undo_audit_action',
    'moderator_preview_rollback_since',
    'moderator_rollback_admin_since',
    'reports_submit',
    'admin_resolve_report',
    'admin_hide_disputed_notice',
    'admin_request_temp_privilege'
  )
ORDER BY p.proname;

-- 6. Spot-check that comments RPCs contain the module-enabled guard and
--    moderator_undo_audit_action contains the double-undo guard.
SELECT
  proname,
  (pg_get_functiondef(oid) LIKE '%core_is_module_enabled(''comments'')%') AS has_comments_guard,
  (pg_get_functiondef(oid) LIKE '%already been undone%') AS has_double_undo_guard
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'comments_toggle_hide_by_poster',
    'comments_delete_own',
    'moderator_undo_audit_action'
  )
ORDER BY p.proname;
