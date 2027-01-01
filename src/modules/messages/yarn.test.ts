import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatYarnExpiryCountdown,
  isYarnExpired,
  validateYarnMessageBody,
} from "./messages-utils";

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

describe("Yarn message validation & 24h expiry helpers", () => {
  it("validates message length cleanly", () => {
    expect(validateYarnMessageBody("   ").ok).toBe(false);
    expect(validateYarnMessageBody("a".repeat(501)).ok).toBe(false);
    const ok = validateYarnMessageBody("  See you at Perm Site gate  ");
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.body).toBe("See you at Perm Site gate");
  });

  it("formats 24-hour wipe countdown accurately", () => {
    const now = Date.parse("2026-12-30T12:00:00.000Z");
    expect(formatYarnExpiryCountdown("2026-12-30T12:45:00.000Z", now)).toBe("Wipes in 45m");
    expect(formatYarnExpiryCountdown("2026-12-30T15:30:00.000Z", now)).toBe("Wipes in 3h 30m");
    expect(formatYarnExpiryCountdown("2026-12-30T11:59:00.000Z", now)).toBe("Expiring");
    expect(isYarnExpired("2026-12-30T11:59:00.000Z", now)).toBe(true);
    expect(isYarnExpired("2026-12-30T13:00:00.000Z", now)).toBe(false);
  });
});

describe("0020 Yarn migration security, portability & off-by-default contracts", () => {
  const sql0020 = readRepoFile("supabase/migrations/0020_messages_yarn.sql");

  it("keeps Yarn switched OFF by default and uses portable core_current_user_id()", () => {
    expect(sql0020).toContain("label = 'Yarn (Messages)'");
    expect(sql0020).not.toContain("is_enabled = true");
    expect(sql0020).toContain("public.core_current_user_id()");
    // Avoid calling auth.uid() directly in SQL body
    const bodyWithoutComments = sql0020
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(bodyWithoutComments).not.toContain("auth.uid()");
  });

  it("revokes direct table access and gates every student RPC on module switch", () => {
    for (const table of [
      "messages_threads",
      "messages_messages",
      "messages_blocks",
      "messages_thread_reports",
    ]) {
      expect(sql0020).toContain(
        `REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`
      );
    }

    for (const fnName of [
      "messages_search_recipients",
      "messages_list_my_threads",
      "messages_get_thread_messages",
      "messages_send_message",
      "messages_set_block",
      "messages_report_thread",
    ]) {
      const body = extractSqlFn(sql0020, fnName);
      expect(body).toContain("SET search_path = ''");
      expect(body).toContain("core_is_module_enabled('messages')");
    }
  });

  it("holds reported threads from 24h wipe and logs every moderator view", () => {
    const purgeBody = extractSqlFn(sql0020, "messages_purge_expired");
    expect(purgeBody).toContain("t.has_open_report = false");
    expect(purgeBody).toContain("m.expires_at <= now()");

    const viewBody = extractSqlFn(sql0020, "messages_moderator_view_reported_thread");
    expect(viewBody).toContain("core_is_moderator()");
    expect(viewBody).toContain("IF NOT v_thread.has_open_report THEN");
    expect(viewBody).toContain("'view_reported_yarn'");
    expect(viewBody).toContain("core_write_audit_log(");

    const resolveBody = extractSqlFn(sql0020, "messages_moderator_resolve_report");
    expect(resolveBody).toContain("has_open_report = false");
    expect(resolveBody).toContain("expires_at <= now()");
    expect(resolveBody).toContain("'resolve_yarn_report'");
  });

  it("revokes PUBLIC/anon execute on all 0020 RPCs and never adds Yarn to BottomNav/DesktopSideNav yet", () => {
    for (const sig of [
      "public.messages_purge_expired()",
      "public.messages_search_recipients(text)",
      "public.messages_list_my_threads()",
      "public.messages_get_thread_messages(uuid)",
      "public.messages_send_message(uuid, text)",
      "public.messages_set_block(uuid, boolean)",
      "public.messages_report_thread(uuid, text, text)",
      "public.messages_moderator_list_reported()",
      "public.messages_moderator_view_reported_thread(uuid, text)",
      "public.messages_moderator_resolve_report(uuid, text)",
    ]) {
      expect(sql0020).toContain(`REVOKE EXECUTE ON FUNCTION ${sig} FROM PUBLIC, anon;`);
      expect(sql0020).toContain(`GRANT EXECUTE ON FUNCTION ${sig} TO authenticated;`);
    }

    const bottomNav = readRepoFile("src/modules/core/components/BottomNav.tsx");
    expect(bottomNav).not.toContain("/messages");

    const headerSlot = readRepoFile("src/modules/messages/components/HeaderYarnSlot.tsx");
    expect(headerSlot).toContain("fetchIsYarnEnabled()");
    expect(headerSlot).toContain("if (!isEnabled) return null;");

    const appShell = readRepoFile("src/modules/core/components/AppShell.tsx");
    expect(appShell).toContain("<HeaderYarnSlot />");

    const postCard = readRepoFile("src/modules/feed/components/PostCard.tsx");
    expect(postCard).toContain("YarnInlineButton");
    expect(postCard).toContain("yarnEnabled={yarnEnabled}");

    const postDetail = readRepoFile("src/modules/feed/components/PostDetailView.tsx");
    expect(postDetail).toContain("YarnInlineButton");

    const yarnEntryPoints = readRepoFile("src/modules/messages/components/YarnEntryPoints.tsx");
    expect(yarnEntryPoints).toContain("if (!yarnEnabled || isPreview) return null;");
    expect(yarnEntryPoints).toContain('cleanName === "Deleted student"');
    expect(yarnEntryPoints).toContain("if (user && user.id === cleanId) return null;");

    const yarnScreen = readRepoFile("src/modules/messages/components/YarnScreen.tsx");
    expect(yarnScreen).toContain("initialRecipient");
  });
});
