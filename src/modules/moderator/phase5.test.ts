import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectUndoneLogIds } from "./moderator-utils";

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

describe("Phase 5 undo race hardening & notification dedup", () => {
  it("adds unique partial index and advisory lock against double-undo races", () => {
    expect(sql0018).toContain("CREATE UNIQUE INDEX IF NOT EXISTS idx_core_audit_log_unique_undone_log_id");
    expect(sql0018).toContain("WHERE action LIKE 'undo_%'");
    const body = extractFn(sql0018, "moderator_undo_audit_action");
    expect(body).toContain("pg_advisory_xact_lock");
    expect(body).toContain("unique_violation");
    expect(body).toContain("removal_source = v_log.before_state->>'removal_source'");
  });

  it("serializes disputed notice hides and notifies once on temp-grant cap", () => {
    const hideBody = extractFn(sql0018, "admin_hide_disputed_notice");
    expect(hideBody).toContain("FOR UPDATE");
    expect(hideBody).toContain("v_post.removed_at IS NULL");

    const reqBody = extractFn(sql0018, "admin_request_temp_privilege");
    expect(reqBody).toContain("v_daily_count = v_daily_limit OR v_weekly_count = v_weekly_limit");
    expect(reqBody).not.toContain("v_daily_count >= v_daily_limit");
  });

  it("revokes PUBLIC/anon execute on updated RPCs", () => {
    expect(sql0018).toContain("REVOKE EXECUTE ON FUNCTION public.moderator_undo_audit_action(uuid, text) FROM PUBLIC, anon;");
    expect(sql0018).toContain("REVOKE EXECUTE ON FUNCTION public.admin_hide_disputed_notice(uuid, text) FROM PUBLIC, anon;");
    expect(sql0018).toContain("REVOKE EXECUTE ON FUNCTION public.admin_request_temp_privilege(text, text) FROM PUBLIC, anon;");
  });

  it("collects undone audit log IDs from undo_* rows", () => {
    const ids = collectUndoneLogIds([
      { action: "hide_post", afterState: { undone_log_id: "ignored" } },
      { action: "undo_hide_post", afterState: { undone_log_id: "log-42" } },
      { action: "undo_hide_comment", afterState: { undone_log_id: "  log-99  " } },
      { action: "undo_hide_place", afterState: null },
    ]);
    expect([...ids]).toEqual(["log-42", "log-99"]);
  });
});
