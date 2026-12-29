import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPostEditWindowStatus } from "@/modules/feed/feed-utils";
import { FROZEN_ADMIN_CONSOLE_MESSAGE } from "./types";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function extractSqlFunctionBody(sql: string, fnName: string): string {
  const marker = `CREATE OR REPLACE FUNCTION public.${fnName}(`;
  const start = sql.indexOf(marker);
  expect(start, `Function ${fnName} not found`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf("$$;", start);
  expect(end, `Closing $$; for ${fnName} not found`).toBeGreaterThan(start);
  return sql.slice(start, end + 3);
}

describe("Phase 4: 30-minute post edit window", () => {
  it("allows editing within 30 minutes and blocks at/after expiry", () => {
    const created = "2026-12-29T10:00:00.000Z";
    const t10 = Date.parse("2026-12-29T10:10:00.000Z");
    const t30 = Date.parse("2026-12-29T10:30:00.000Z");
    const t31 = Date.parse("2026-12-29T10:31:00.000Z");

    expect(getPostEditWindowStatus(created, t10).canEdit).toBe(true);
    expect(getPostEditWindowStatus(created, t10).remainingMinutes).toBe(20);
    expect(getPostEditWindowStatus(created, t30).canEdit).toBe(false);
    expect(getPostEditWindowStatus(created, t31).canEdit).toBe(false);
    expect(getPostEditWindowStatus(created, t31).label).toContain("30 minutes");
  });

  it("enforces the 30-minute deadline in both SQL trigger/RPC and server action", () => {
    const sql0017 = readRepoFile("supabase/migrations/0017_phase4_business_rules.sql");
    const triggerFn = extractSqlFunctionBody(sql0017, "feed_enforce_edit_window");
    expect(triggerFn).toContain("interval '30 minutes'");
    expect(triggerFn).toContain("current_user IN ('anon', 'authenticated')");

    const editRpc = extractSqlFunctionBody(sql0017, "feed_edit_own_post");
    expect(editRpc).toContain("interval '30 minutes'");
    expect(editRpc).toContain("FOR UPDATE");

    const feedActions = readRepoFile("src/modules/feed/feed-actions.ts");
    expect(feedActions).toContain('supabase.rpc("feed_edit_own_post"');
  });
});

describe("Phase 4: voting rules (1 initial + 2 changes/day Africa/Lagos)", () => {
  const sql0017 = readRepoFile("supabase/migrations/0017_phase4_business_rules.sql");

  it("enforces Africa/Lagos daily change limit with advisory locks in feed and transport RPCs", () => {
    const noticeVote = extractSqlFunctionBody(sql0017, "feed_cast_notice_vote");
    expect(noticeVote).toContain("Africa/Lagos");
    expect(noticeVote).toContain("pg_advisory_xact_lock");
    expect(noticeVote).toContain("v_changes_used >= 2");
    expect(noticeVote).toContain("'changes_remaining'");

    const fareVote = extractSqlFunctionBody(sql0017, "transport_cast_fare_vote");
    expect(fareVote).toContain("Africa/Lagos");
    expect(fareVote).toContain("pg_advisory_xact_lock");
    expect(fareVote).toContain("v_existing.changes_today >= 2");
    expect(fareVote).toContain("'changes_remaining'");
  });

  it("shows remaining vote change counts in NoticeVoteBar and RouteDetailScreen", () => {
    const noticeBar = readRepoFile("src/modules/feed/components/NoticeVoteBar.tsx");
    const routeScreen = readRepoFile("src/modules/transport/components/RouteDetailScreen.tsx");
    expect(noticeBar).toContain("of 2 vote changes remaining today");
    expect(routeScreen).toContain("of 2 vote changes remaining today");
  });
});

describe("Phase 4: frozen Admin console", () => {
  it("uses the exact required frozen message", () => {
    expect(FROZEN_ADMIN_CONSOLE_MESSAGE).toBe(
      "Admin console access freezed, Contact relevant authorities for resolution"
    );
  });

  it("keeps /admin accessible to frozen admins without fetching or exposing privileged data", () => {
    const adminService = readRepoFile("src/modules/admin/admin-service.ts");
    const adminPage = readRepoFile("src/app/admin/page.tsx");
    const adminScreen = readRepoFile("src/modules/admin/components/AdminScreen.tsx");

    expect(adminService).toContain("isFrozen: true");
    expect(adminPage).toContain("if (!scope || scope.isFrozen)");
    expect(adminScreen).toContain("if (effectiveScope.isFrozen)");
    expect(adminScreen).toContain("FROZEN_ADMIN_CONSOLE_MESSAGE");
  });
});
