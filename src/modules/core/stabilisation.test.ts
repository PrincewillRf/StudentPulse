import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRODUCTION_ORIGIN,
  getAllowedOrigins,
  sanitizeReturnPath,
  selectTrustedOrigin,
} from "./redirect";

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

describe("Stabilisation: trusted origin validation", () => {
  it("allows only the official origin, configured site URL, and Vercel URL in production", () => {
    const allowed = getAllowedOrigins({
      nodeEnv: "production",
      siteUrl: "https://studentpulse.ng",
      vercelUrl: "studentpulse-preview.vercel.app",
    });

    expect(allowed).toContain(DEFAULT_PRODUCTION_ORIGIN);
    expect(allowed).toContain("https://studentpulse.ng");
    expect(allowed).toContain("https://studentpulse-preview.vercel.app");
    expect(allowed).not.toContain("http://localhost:3000");
  });

  it("rejects spoofed Origin and X-Forwarded-Host headers in production", () => {
    const resolved = selectTrustedOrigin(
      {
        originHeader: "https://evil-phish.example",
        forwardedHost: "attacker.example",
        host: "evil.example",
        forwardedProto: "http",
      },
      { nodeEnv: "production" }
    );

    expect(resolved).toBe(DEFAULT_PRODUCTION_ORIGIN);
  });

  it("accepts the official deployment host and configured NEXT_PUBLIC_SITE_URL", () => {
    expect(
      selectTrustedOrigin(
        { forwardedHost: "studentpulse-sooty.vercel.app", forwardedProto: "https" },
        { nodeEnv: "production" }
      )
    ).toBe(DEFAULT_PRODUCTION_ORIGIN);

    expect(
      selectTrustedOrigin(
        { originHeader: "https://studentpulse.ng" },
        { nodeEnv: "production", siteUrl: "https://studentpulse.ng" }
      )
    ).toBe("https://studentpulse.ng");
  });

  it("rejects credentialed or malformed Origin values", () => {
    expect(
      selectTrustedOrigin(
        { originHeader: "https://user:pass@studentpulse-sooty.vercel.app" },
        { nodeEnv: "production" }
      )
    ).toBe(DEFAULT_PRODUCTION_ORIGIN);

    expect(
      selectTrustedOrigin(
        { originHeader: "javascript:alert(1)" },
        { nodeEnv: "production" }
      )
    ).toBe(DEFAULT_PRODUCTION_ORIGIN);
  });

  it("allows localhost dev origins only outside production", () => {
    expect(
      selectTrustedOrigin(
        { originHeader: "http://localhost:3001" },
        { nodeEnv: "development" }
      )
    ).toBe("http://localhost:3001");

    expect(
      selectTrustedOrigin(
        { originHeader: "http://localhost:3001" },
        { nodeEnv: "production" }
      )
    ).toBe(DEFAULT_PRODUCTION_ORIGIN);
  });

  it("keeps sanitizeReturnPath strict against open redirects", () => {
    expect(sanitizeReturnPath("//evil.com")).toBe("/");
    expect(sanitizeReturnPath("/\\evil.com")).toBe("/");
    expect(sanitizeReturnPath("/places?tab=food")).toBe("/places?tab=food");
  });
});

describe("Stabilisation: migration 0015 security contracts", () => {
  const sql0015 = readRepoFile(
    "supabase/migrations/0015_security_and_notifications_polish.sql"
  );

  it("checks authorization BEFORE querying protected records", () => {
    const cases: Array<[string, string, string]> = [
      ["places_admin_set_verified", "core_is_active_admin(NULL, 'places')", "FROM public.places_places"],
      ["complaints_admin_set_status", "core_is_active_admin(NULL, 'complaints')", "FROM public.complaints_complaints"],
      ["complaints_admin_escalate", "core_is_active_admin(NULL, 'complaints')", "FROM public.complaints_complaints"],
      ["complaints_set_visibility", "core_is_active_admin(NULL, 'complaints')", "FROM public.complaints_complaints"],
      ["admin_hide_disputed_notice", "core_is_active_admin(NULL, 'feed')", "FROM public.feed_posts"],
      ["admin_rename_faculty", "core_is_active_admin(NULL, 'profiles')", "FROM public.profiles_faculties"],
      ["admin_rename_department", "core_is_active_admin(NULL, 'profiles')", "FROM public.profiles_departments"],
      ["profiles_merge_faculties", "core_is_active_admin(NULL, 'profiles')", "FROM public.profiles_faculties"],
      ["profiles_merge_departments", "core_is_active_admin(NULL, 'profiles')", "FROM public.profiles_departments"],
      ["admin_resolve_report", "core_is_active_admin(NULL, 'reports')", "FROM public.reports_reports"],
    ];

    for (const [fn, authCheck, lookup] of cases) {
      const body = extractSqlFunctionBody(sql0015, fn);
      const authIdx = body.indexOf(authCheck);
      const lookupIdx = body.indexOf(lookup);
      expect(authIdx, `${fn} missing auth check`).toBeGreaterThan(-1);
      expect(lookupIdx, `${fn} missing table lookup`).toBeGreaterThan(-1);
      expect(authIdx, `${fn} must check auth before lookup`).toBeLessThan(lookupIdx);
    }
  });

  it("enforces comments module switch on hide and delete RPCs", () => {
    for (const fn of ["comments_toggle_hide_by_poster", "comments_delete_own"]) {
      const body = extractSqlFunctionBody(sql0015, fn);
      expect(body).toContain("core_is_module_enabled('comments')");
    }
  });

  it("prevents double-undoing the same audit log entry", () => {
    const body = extractSqlFunctionBody(sql0015, "moderator_undo_audit_action");
    expect(body).toContain("already been undone");
    expect(body).toContain("undone_log_id");
    expect(body).toContain("v_log.action LIKE 'undo_%'");
  });

  it("separates password-reset auth check from post-send audit logging", () => {
    const authFn = extractSqlFunctionBody(sql0015, "admin_authorize_password_reset_link");
    expect(authFn).not.toContain("core_write_audit_log");

    const logFn = extractSqlFunctionBody(sql0015, "admin_log_password_reset_link_outcome");
    expect(logFn).toContain("admin_has_active_temp_grant('send_password_reset')");
    expect(logFn).toContain("send_password_reset_link_failed");
    expect(logFn).toContain("core_write_audit_log");
  });

  it("revokes EXECUTE from PUBLIC and anon on sensitive RPCs", () => {
    const expectedRevokes = [
      "places_admin_set_verified(uuid, boolean)",
      "complaints_admin_set_status(uuid, text)",
      "complaints_admin_escalate(uuid, text)",
      "complaints_set_visibility(uuid, text, text)",
      "complaints_moderator_view_author(uuid, text)",
      "moderator_undo_audit_action(uuid, text)",
      "admin_authorize_password_reset_link(text)",
      "admin_log_password_reset_link_outcome(text, text, text)",
      "comments_toggle_hide_by_poster(uuid, boolean)",
      "comments_delete_own(uuid)",
      "follow_toggle(text, text, text)",
      "follow_create_notification(uuid, text, text, text, text)",
    ];

    for (const sig of expectedRevokes) {
      expect(sql0015).toContain(`REVOKE EXECUTE ON FUNCTION public.${sig} FROM PUBLIC, anon`);
    }
  });

  it("wires internal notifications for hides and temp-grant limits", () => {
    for (const fn of [
      "reports_submit",
      "admin_resolve_report",
      "admin_hide_disputed_notice",
      "complaints_set_visibility",
      "admin_request_temp_privilege",
    ]) {
      const body = extractSqlFunctionBody(sql0015, fn);
      expect(body).toContain("public.follow_create_notification(");
    }
  });

  it("pins search_path = '' on every SECURITY DEFINER function and avoids dynamic SQL", () => {
    const fnCount = (sql0015.match(/^SECURITY DEFINER$/gm) ?? []).length;
    const pinnedCount = (sql0015.match(/^SET search_path = ''$/gm) ?? []).length;
    expect(fnCount).toBe(20);
    expect(pinnedCount).toBe(fnCount);
    expect(sql0015).not.toMatch(/\bEXECUTE\s+format\(/i);
    expect(sql0015).not.toMatch(/\bEXECUTE\s+'/i);
  });
});

describe("Stabilisation: TS correctness fixes", () => {
  it("uses centralized resolveTrustedOrigin in auth and admin actions", () => {
    const authActions = readRepoFile("src/modules/core/auth-actions.ts");
    const adminActions = readRepoFile("src/modules/admin/admin-actions.ts");
    expect(authActions).toContain("resolveTrustedOrigin");
    expect(adminActions).toContain("resolveTrustedOrigin");
    expect(authActions).not.toContain('headerStore.get("x-forwarded-host")');
    expect(adminActions).not.toContain('headerStore.get("x-forwarded-host")');
  });

  it("logs password reset outcome only after resetPasswordForEmail completes", () => {
    const adminActions = readRepoFile("src/modules/admin/admin-actions.ts");
    const grantIdx = adminActions.indexOf("admin_has_active_temp_grant");
    const sendIdx = adminActions.indexOf("resetPasswordForEmail");
    const logIdx = adminActions.indexOf("admin_log_password_reset_link_outcome");
    expect(grantIdx).toBeGreaterThan(-1);
    expect(sendIdx).toBeGreaterThan(grantIdx);
    expect(logIdx).toBeGreaterThan(sendIdx);
  });

  it("keeps inline feedback and loading state on the AdminScreen reset-link form", () => {
    const adminScreen = readRepoFile("src/modules/admin/components/AdminScreen.tsx");
    expect(adminScreen).toContain("resetFeedback");
    expect(adminScreen).toContain("isSendingReset");
    expect(adminScreen).toContain("role={resetFeedback.kind === \"error\" ? \"alert\" : \"status\"}");
  });

  it("populates narrowFacultyName and narrowDepartmentName from profiles helpers", () => {
    const feedService = readRepoFile("src/modules/feed/feed-service.ts");
    expect(feedService).toContain("buildNarrowNameMaps");
    expect(feedService).toContain("fetchActiveFaculties");
    expect(feedService).toContain("fetchActiveDepartments");
    expect(feedService).not.toContain("narrowFacultyName: null,");
    expect(feedService).not.toContain("narrowDepartmentName: null,");
  });

  it("hides the For you tab from guests when Supabase is configured", () => {
    const feedScreen = readRepoFile("src/modules/feed/components/FeedScreen.tsx");
    expect(feedScreen).toContain("const canUseForYou = isLoggedIn || !isSupabaseReady;");
    expect(feedScreen).toContain("if (canUseForYou)");
    expect(feedScreen).toContain("const effectiveTab =");
  });

  it("handles over_email_send_rate_limit cleanly without breaking enumeration safety", () => {
    const authActions = readRepoFile("src/modules/core/auth-actions.ts");
    expect(authActions).toContain('error.code === "over_email_send_rate_limit"');
    expect(authActions).toContain("Email or password did not match");
    expect(authActions).toContain(
      "If an account exists for that email, a password reset link is on its way."
    );

    const adminActions = readRepoFile("src/modules/admin/admin-actions.ts");
    expect(adminActions).toContain('resetError.code === "over_email_send_rate_limit"');
    expect(adminActions).toContain("admin_log_password_reset_link_outcome");
  });

  it("maps expired/invalid auth callback links to safe static login flags", () => {
    const callbackRoute = readRepoFile("src/app/auth/callback/route.ts");
    expect(callbackRoute).toContain('errorCode === "otp_expired"');
    expect(callbackRoute).toContain("/login?authError=expired");
    expect(callbackRoute).toContain("/login?authError=invalid");
    expect(callbackRoute).not.toContain("error_description");

    const authForms = readRepoFile("src/modules/core/components/AuthForms.tsx");
    expect(authForms).toContain('authError === "expired"');
    expect(authForms).toContain('authError === "invalid"');
  });
});
