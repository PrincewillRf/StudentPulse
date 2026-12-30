import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectUndoneLogIds } from "./moderator-utils";

const sql0017 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0017_phase4_business_rules.sql"),
  "utf8"
);

const sql0018 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0018_phase5_undo_and_notifications.sql"),
  "utf8"
);

function extractFn(sql: string, name: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `missing function ${name}`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf("$$;", start);
  expect(end, `unterminated function ${name}`).toBeGreaterThan(start);
  return sql.slice(start, end);
}

describe("Phase 4 & 5 security contracts, undo/rollback hardening & notification dedup", () => {
  it("preserves module kill-switches and audience/photo edit guards in 0017", () => {
    const triggerBody = extractFn(sql0017, "feed_enforce_edit_window");
    expect(triggerBody).toContain("NEW.is_all_campuses IS DISTINCT FROM OLD.is_all_campuses");
    expect(triggerBody).toContain("NEW.narrow_faculty_id IS DISTINCT FROM OLD.narrow_faculty_id");
    expect(triggerBody).toContain("NEW.narrow_department_id IS DISTINCT FROM OLD.narrow_department_id");
    expect(triggerBody).toContain("NEW.narrow_levels IS DISTINCT FROM OLD.narrow_levels");
    expect(triggerBody).toContain("NEW.has_photo IS DISTINCT FROM OLD.has_photo");

    expect(extractFn(sql0017, "feed_edit_own_post")).toContain("core_is_module_enabled('feed')");
    expect(extractFn(sql0017, "feed_cast_notice_vote")).toContain("core_is_module_enabled('feed')");
    expect(extractFn(sql0017, "transport_cast_fare_vote")).toContain("core_is_module_enabled('transport')");
  });

  it("adds unique partial index and advisory lock against double-undo races", () => {
    expect(sql0018).toContain("CREATE UNIQUE INDEX IF NOT EXISTS idx_core_audit_log_unique_undone_log_id");
    expect(sql0018).toContain("WHERE action LIKE 'undo_%'");
    const body = extractFn(sql0018, "moderator_undo_audit_action");
    expect(body).toContain("pg_advisory_xact_lock");
    expect(body).toContain("unique_violation");
    expect(body).toContain("removal_source = v_log.before_state->>'removal_source'");
  });

  it("supports full undo and rollback for all reversible admin actions", () => {
    const undoBody = extractFn(sql0018, "moderator_undo_audit_action");
    expect(undoBody).toContain("v_log.action = 'escalate_complaint'");
    expect(undoBody).toContain("v_log.after_state->'resolved_report_ids'");
    expect(undoBody).toContain("v_log.before_state->'moved_profile_ids'");
    expect(undoBody).toContain("v_log.before_state->'moved_department_ids'");

    const escalateBody = extractFn(sql0018, "complaints_admin_escalate");
    expect(escalateBody).toContain("'escalated_to_moderator', v_row.escalated_to_moderator");
    expect(escalateBody).toContain("true,");

    const resolveBody = extractFn(sql0018, "admin_resolve_report");
    expect(resolveBody).toContain("'resolved_report_ids'");
    expect(resolveBody).toContain("'removal_source', p.removal_source");
    expect(resolveBody).toContain("'removal_source', c.removal_source");

    const mergeFacBody = extractFn(sql0018, "profiles_merge_faculties");
    expect(mergeFacBody).toContain("'moved_profile_ids'");
    expect(mergeFacBody).toContain("'moved_department_ids'");

    const mergeDeptBody = extractFn(sql0018, "profiles_merge_departments");
    expect(mergeDeptBody).toContain("'moved_profile_ids'");

    const previewBody = extractFn(sql0018, "moderator_preview_rollback_since");
    expect(previewBody).toContain("NOT EXISTS (");
    expect(previewBody).toContain("l.action NOT LIKE 'undo_%'");

    const rollbackBody = extractFn(sql0018, "moderator_rollback_admin_since");
    expect(rollbackBody).toContain("NOT EXISTS (");
    expect(rollbackBody).toContain("l.action NOT LIKE 'undo_%'");
  });

  it("hardens disputed notice hides and temp-grant requests", () => {
    const hideBody = extractFn(sql0018, "admin_hide_disputed_notice");
    expect(hideBody).toContain("FOR UPDATE");
    expect(hideBody).toContain("v_post.removed_at IS NULL");
    expect(hideBody).toContain("v_post.type <> 'notice'");
    expect(hideBody).toContain("NOT v_post.is_all_campuses");

    const reqBody = extractFn(sql0018, "admin_request_temp_privilege");
    expect(reqBody).toContain("v_daily_count = v_daily_limit OR v_weekly_count = v_weekly_limit");
    expect(reqBody).not.toContain("v_daily_count >= v_daily_limit");
    expect(reqBody).toContain("char_length(v_clean_reason) < 5");
    expect(reqBody).toContain("'manage_admins'");
  });

  it("revokes PUBLIC/anon execute on all updated 0018 RPCs", () => {
    for (const sig of [
      "public.moderator_undo_audit_action(uuid, text)",
      "public.moderator_preview_rollback_since(uuid, timestamptz)",
      "public.moderator_rollback_admin_since(uuid, timestamptz, text)",
      "public.complaints_admin_escalate(uuid, text)",
      "public.admin_resolve_report(uuid, text, text)",
      "public.profiles_merge_faculties(uuid, uuid)",
      "public.profiles_merge_departments(uuid, uuid)",
      "public.admin_hide_disputed_notice(uuid, text)",
      "public.admin_request_temp_privilege(text, text)",
    ]) {
      expect(sql0018).toContain(`REVOKE EXECUTE ON FUNCTION ${sig} FROM PUBLIC, anon;`);
      expect(sql0018).toContain(`GRANT EXECUTE ON FUNCTION ${sig} TO authenticated;`);
    }
  });

  it("collects undone audit log IDs from structured after_state and legacy notes", () => {
    const ids = collectUndoneLogIds([
      { action: "hide_post", afterState: { undone_log_id: "ignored" }, note: "Undid audit entry ignored" },
      { action: "undo_hide_post", afterState: { undone_log_id: "log-42" }, note: null },
      { action: "undo_hide_comment", afterState: { undone_log_id: "  log-99  " }, note: null },
      { action: "undo_hide_place", afterState: null, note: "Undid audit entry 12345678-1234-1234-1234-1234567890ab" },
      { action: "undo_rename_faculty", afterState: null, note: "Rollback [log:abcdef12-3456-7890-abcd-ef1234567890]" },
    ]);
    expect([...ids]).toEqual([
      "log-42",
      "log-99",
      "12345678-1234-1234-1234-1234567890ab",
      "abcdef12-3456-7890-abcd-ef1234567890",
    ]);
  });
});
