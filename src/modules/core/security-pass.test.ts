import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getRateLimitMessage } from "./errors";
import { getAccountErasureConfig } from "./supabase-admin";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function read(rel: string): string {
  // Normalize CRLF so assertions are platform-independent.
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

describe("rate-limit error mapping", () => {
  it("maps the database throttle message to a friendly sentence", () => {
    const err = { message: "You are doing that too quickly. Please wait a few minutes." };
    expect(getRateLimitMessage(err)).toMatch(/too quickly/i);
  });

  it("returns null for unrelated errors and malformed input", () => {
    expect(getRateLimitMessage({ message: "duplicate key" })).toBeNull();
    expect(getRateLimitMessage(null)).toBeNull();
    expect(getRateLimitMessage(undefined)).toBeNull();
    expect(getRateLimitMessage("string error")).toBeNull();
  });
});

describe("account erasure configuration", () => {
  const KEYS = [
    "ACCOUNT_ERASURE_ENABLED",
    "ACCOUNT_ERASURE_SENTINEL_USER_ID",
  ] as const;
  const original: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) original[k] = process.env[k];
  });
  afterEach(() => {
    for (const k of KEYS) {
      const v = original[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  function setEnv(values: Record<string, string | undefined>) {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  it("is disabled by default even with a sentinel id", () => {
    setEnv({
      ACCOUNT_ERASURE_ENABLED: undefined,
      ACCOUNT_ERASURE_SENTINEL_USER_ID: "11111111-1111-1111-1111-111111111111",
    });
    expect(getAccountErasureConfig().enabled).toBe(false);
  });

  it("requires the exact true flag and a sentinel id", () => {
    setEnv({ ACCOUNT_ERASURE_ENABLED: "true", ACCOUNT_ERASURE_SENTINEL_USER_ID: "abc" });
    const cfg = getAccountErasureConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.sentinelUserId).toBe("abc");

    setEnv({ ACCOUNT_ERASURE_ENABLED: "TRUE", ACCOUNT_ERASURE_SENTINEL_USER_ID: "" });
    const cfg2 = getAccountErasureConfig();
    expect(cfg2.enabled).toBe(true);
    expect(cfg2.sentinelUserId).toBeNull();

    setEnv({ ACCOUNT_ERASURE_ENABLED: "yes", ACCOUNT_ERASURE_SENTINEL_USER_ID: "x" });
    expect(getAccountErasureConfig().enabled).toBe(false);
  });
});

describe("migration sequence and security migrations", () => {
  const dir = path.join(REPO_ROOT, "supabase/migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql"));
  const numbered = files
    .map((f) => ({ f, n: Number(f.slice(0, 4)) }))
    .filter((x) => Number.isInteger(x.n));

  it("has unique, gap-free 4-digit migration numbers", () => {
    const nums = numbered.map((x) => x.n).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(nums.length);
    for (let i = 0; i < nums.length; i++) {
      expect(nums[i]).toBe(i + 1);
    }
  });

  it("ships the rate-limit and safe-erasure migrations at 0021/0022", () => {
    expect(files).toContain("0021_abuse_rate_limits.sql");
    expect(files).toContain("0022_account_identity_erasure.sql");
  });

  it("0021 throttles every user-content table with the shared trigger fn", () => {
    const sql = read("supabase/migrations/0021_abuse_rate_limits.sql");
    for (const table of [
      "feed_posts",
      "comments_comments",
      "reports_reports",
      "complaints_complaints",
      "transport_fare_complaints",
      "places_reviews",
    ]) {
      expect(sql, `rate limit should cover ${table}`).toContain(table);
    }
    expect(sql).toContain("core_enforce_insert_rate_limit");
    expect(sql).toMatch(/too quickly/i);
    // Idempotent re-runs.
    expect(sql).toContain("CREATE OR REPLACE FUNCTION");
    expect(sql).toMatch(/DROP TRIGGER IF EXISTS/);
  });

  it("0022 reassigns retained content to a sentinel before auth deletion", () => {
    const sql = read("supabase/migrations/0022_account_identity_erasure.sql");
    for (const table of [
      "feed_posts",
      "comments_comments",
      "reports_reports",
      "complaints_complaints",
      "transport_fare_complaints",
      "places_reviews",
    ]) {
      expect(sql, `erasure should retain ${table}`).toContain(`UPDATE public.${table}`);
    }
    expect(sql).toContain("profiles_prepare_identity_erasure");
    expect(sql).toMatch(/REVOKE[\s\S]*FROM PUBLIC/);
    expect(sql).toMatch(/REVOKE[\s\S]*FROM anon/);
    // SQL must never delete auth.users directly (the Admin API does that after reassignment).
    expect(sql).not.toMatch(/DELETE FROM auth\.users/i);
  });
});

describe("security wiring is present in the app", () => {
  it("maps rate-limit errors in all six create actions", () => {
    for (const rel of [
      "src/modules/feed/feed-actions.ts",
      "src/modules/comments/comments-actions.ts",
      "src/modules/reports/reports-actions.ts",
      "src/modules/complaints/complaints-actions.ts",
      "src/modules/places/places-actions.ts",
      "src/modules/transport/transport-actions.ts",
    ]) {
      const src = read(rel);
      expect(src, rel).toContain("getRateLimitMessage");
    }
  });

  it("wires the opt-in sentinel erasure into the account action", () => {
    const src = read("src/modules/profiles/profiles-actions.ts");
    expect(src).toContain("getSupabaseAdminClient");
    expect(src).toContain("profiles_prepare_identity_erasure");
    expect(src).toContain("auth.admin.deleteUser");
  });

  it("sets CSP + HSTS and keeps the proxy refresh-only", () => {
    const config = read("next.config.ts");
    expect(config).toContain("Content-Security-Policy");
    expect(config).toContain("Strict-Transport-Security");

    const proxy = read("src/proxy.ts");
    expect(proxy).toContain("createServerClient");
    expect(proxy).toContain("getUser");
    // Refresh-only: the proxy must not redirect or make authorization decisions.
    expect(proxy).not.toMatch(/NextResponse\.redirect/);
    expect(proxy).not.toMatch(/\bredirect\(/);
  });

  it("normalizes line endings and provides the bundle check", () => {
    expect(read(".gitattributes")).toContain("eol=lf");
    const pkg = JSON.parse(read("package.json")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.["bundle:report"]).toContain("check-first-load.mjs");
    expect(fs.existsSync(path.join(REPO_ROOT, "scripts/check-first-load.mjs"))).toBe(true);
  });
});
