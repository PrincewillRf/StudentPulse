import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeYarnUnreadCount,
  hasNewYarnMessages,
  mergeYarnMessages,
  sumYarnUnread,
} from "./messages-utils";
import type { YarnMessageRecord } from "./types";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function extractSqlFn(sql: string, name: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `missing function ${name}`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf("$$;", start);
  expect(end, `unterminated function ${name}`).toBeGreaterThan(start);
  return sql.slice(start, end);
}

function msg(
  id: string,
  senderId: string,
  createdAt: string
): YarnMessageRecord {
  return {
    messageId: id,
    senderId,
    body: id,
    createdAt,
    expiresAt: "2027-01-02T00:00:00.000Z",
  };
}

describe("Yarn live message merge & unread helpers", () => {
  it("merges polled messages without duplicates and keeps time order", () => {
    const a = msg("a", "peer", "2027-01-01T10:00:00.000Z");
    const b = msg("b", "me", "2027-01-01T10:01:00.000Z");
    const bAgain = msg("b", "me", "2027-01-01T10:01:00.000Z");
    const c = msg("c", "peer", "2027-01-01T10:02:00.000Z");

    const merged = mergeYarnMessages([a, b], [bAgain, c]);
    expect(merged.map((m) => m.messageId)).toEqual(["a", "b", "c"]);
  });

  it("detects whether a poll brought a genuinely new message", () => {
    const a = msg("a", "peer", "2027-01-01T10:00:00.000Z");
    const b = msg("b", "peer", "2027-01-01T10:01:00.000Z");
    expect(hasNewYarnMessages([a], [a])).toBe(false);
    expect(hasNewYarnMessages([a], [a, b])).toBe(true);
    expect(hasNewYarnMessages([], [])).toBe(false);
  });

  it("counts only incoming messages newer than the read marker", () => {
    const messages = [
      msg("old-peer", "peer", "2027-01-01T09:59:00.000Z"),
      msg("read-peer", "peer", "2027-01-01T10:00:30.000Z"),
      msg("new-peer", "peer", "2027-01-01T10:05:00.000Z"),
      msg("own", "me", "2027-01-01T10:06:00.000Z"),
    ];
    const readAt = "2027-01-01T10:01:00.000Z";
    expect(computeYarnUnreadCount(messages, readAt, "me")).toBe(1);
    // No read marker -> every incoming (non-self) message is unread.
    expect(computeYarnUnreadCount(messages, null, "me")).toBe(3);
    // Guests / unknown user -> 0.
    expect(computeYarnUnreadCount(messages, null, null)).toBe(0);
  });

  it("sums a thread->count map defensively", () => {
    expect(sumYarnUnread({ a: 2, b: 3 })).toBe(5);
    expect(sumYarnUnread(null)).toBe(0);
    expect(sumYarnUnread({ a: Number.NaN })).toBe(0);
  });
});

describe("0024 Yarn read-state migration contract", () => {
  const sql = readRepoFile("supabase/migrations/0024_yarn_read_state_live.sql");

  it("creates a per-participant read-state table with no direct grants", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.messages_thread_reads");
    expect(sql).toContain("PRIMARY KEY (thread_id, user_id)");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "REVOKE ALL ON public.messages_thread_reads FROM PUBLIC, anon, authenticated;"
    );
  });

  it("adds a participant-checked mark-read RPC with upsert", () => {
    const body = extractSqlFn(sql, "messages_mark_thread_read");
    expect(body).toContain("SET search_path = ''");
    expect(body).toContain("core_is_module_enabled('messages')");
    expect(body).toContain("v_thread.user_a_id <> v_uid");
    expect(body).toContain("ON CONFLICT (thread_id, user_id)");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.messages_mark_thread_read(uuid) FROM PUBLIC, anon;"
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.messages_mark_thread_read(uuid) TO authenticated;"
    );
  });

  it("adds unread-count and total RPCs that exclude own/expired/read messages", () => {
    const counts = extractSqlFn(sql, "messages_thread_unread_counts");
    expect(counts).toContain("SET search_path = ''");
    expect(counts).toContain("core_is_module_enabled('messages')");
    expect(counts).toContain("m.sender_id <> v_uid");
    expect(counts).toContain("m.expires_at > now()");
    expect(counts).toContain("m.created_at > COALESCE(r.last_read_at, to_timestamp(0))");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.messages_thread_unread_counts() FROM PUBLIC, anon;"
    );

    const total = extractSqlFn(sql, "messages_unread_total");
    expect(total).toContain("SET search_path = ''");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.messages_unread_total() FROM PUBLIC, anon;"
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.messages_unread_total() TO authenticated;"
    );
  });
});

describe("Yarn live + unread wiring", () => {
  it("exposes unread + mark-read server actions and service readers", () => {
    const actions = readRepoFile("src/modules/messages/messages-actions.ts");
    expect(actions).toContain("export async function getYarnUnreadCountsAction");
    expect(actions).toContain("export async function markYarnThreadReadAction");
    expect(actions).toContain("messages_thread_unread_counts");
    expect(actions).toContain("messages_mark_thread_read");

    const service = readRepoFile("src/modules/messages/messages-service.ts");
    expect(service).toContain("export async function fetchYarnUnreadCounts");
    expect(service).toContain("export async function fetchYarnUnreadTotal");
  });

  it("wires polling, merge, read markers and badges into YarnScreen", () => {
    const screen = readRepoFile("src/modules/messages/components/YarnScreen.tsx");
    expect(screen).toContain("initialUnreadByThread");
    expect(screen).toContain("YARN_THREAD_POLL_INTERVAL_MS");
    expect(screen).toContain("YARN_UNREAD_POLL_INTERVAL_MS");
    expect(screen).toContain("mergeYarnMessages");
    expect(screen).toContain("hasNewYarnMessages");
    expect(screen).toContain("markYarnThreadReadAction");
    expect(screen).toContain("getYarnUnreadCountsAction");
    expect(screen).toContain("visibilitychange");
  });

  it("shows a live unread badge in the header slot/icon and loads initial total", () => {
    const slot = readRepoFile("src/modules/messages/components/HeaderYarnSlot.tsx");
    expect(slot).toContain("fetchIsYarnEnabled()");
    expect(slot).toContain("if (!isEnabled) return null;");
    expect(slot).toContain("fetchYarnUnreadTotal()");
    expect(slot).toContain("initialUnreadCount={initialUnreadCount}");

    const icon = readRepoFile("src/modules/messages/components/YarnEntryPoints.tsx");
    expect(icon).toContain("getYarnUnreadCountsAction");
    expect(icon).toContain("YARN_HEADER_POLL_INTERVAL_MS");
    expect(icon).toContain("visibleUnreadCount > 0");
  });

  it("passes initial unread counts from the messages page", () => {
    const page = readRepoFile("src/app/messages/page.tsx");
    expect(page).toContain("fetchYarnUnreadCounts");
    expect(page).toContain("initialUnreadByThread={initialUnreadByThread}");
  });
});
