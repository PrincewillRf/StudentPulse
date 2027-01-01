import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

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

describe("0019 hidden complaints moderation queue & undo safeguards", () => {
  const sql0019 = readRepoFile(
    "supabase/migrations/0019_complaints_moderation_queue.sql"
  );

  it("enforces auth-before-lookup, search_path, and anonymous author masking in complaints_list_for_moderation", () => {
    const body = extractSqlFn(sql0019, "complaints_list_for_moderation");
    expect(body).toContain("SET search_path = ''");
    expect(body).toContain("core_is_moderator()");
    expect(body).toContain("core_is_active_admin(NULL, 'complaints')");
    expect(body).toContain(
      "CASE WHEN c.is_anonymous THEN NULL ELSE c.author_id END AS public_author_id"
    );
    expect(body.indexOf("core_is_active_admin(NULL, 'complaints')")).toBeLessThan(
      body.indexOf("FROM public.complaints_complaints")
    );
    expect(body).toContain("ORDER BY");
    expect(body).toContain("(c.removed_at IS NULL) ASC");
  });

  it("protects moderator_hide and author_delete rows from admin restore while keeping actions reversible", () => {
    for (const fnName of [
      "complaints_set_visibility",
      "transport_set_fare_complaint_visibility",
    ]) {
      const body = extractSqlFn(sql0019, fnName);
      expect(body).toContain("SET search_path = ''");
      expect(body).toContain("FOR UPDATE");
      expect(body).toContain("v_row.removal_source = 'moderator_hide'");
      expect(body).toContain("v_row.removal_source = 'author_delete'");
      expect(body).toContain("'removed_by', v_row.removed_by");
      expect(body).toContain("core_write_audit_log(");
      expect(body).toContain("true,");
    }

    const genBody = extractSqlFn(sql0019, "complaints_set_visibility");
    expect(genBody.indexOf("core_is_active_admin(NULL, 'complaints')")).toBeLessThan(
      genBody.indexOf("FROM public.complaints_complaints")
    );

    const fareBody = extractSqlFn(sql0019, "transport_set_fare_complaint_visibility");
    expect(fareBody.indexOf("core_is_active_admin(NULL, 'transport')")).toBeLessThan(
      fareBody.indexOf("FROM public.transport_fare_complaints")
    );
  });

  it("revokes PUBLIC/anon execute on all 0019 RPCs and grants only authenticated", () => {
    for (const sig of [
      "public.complaints_list_for_moderation()",
      "public.complaints_set_visibility(uuid, text, text)",
      "public.transport_set_fare_complaint_visibility(uuid, text, text)",
    ]) {
      expect(sql0019).toContain(
        `REVOKE EXECUTE ON FUNCTION ${sig} FROM PUBLIC, anon;`
      );
      expect(sql0019).toContain(`GRANT EXECUTE ON FUNCTION ${sig} TO authenticated;`);
    }
  });

  it("wires hidden complaints into /admin and /moderator while keeping frozen admin zero-data guard", () => {
    const adminPage = readRepoFile("src/app/admin/page.tsx");
    const modPage = readRepoFile("src/app/moderator/page.tsx");
    const transportActions = readRepoFile("src/modules/transport/transport-actions.ts");
    const complaintsActions = readRepoFile("src/modules/complaints/complaints-actions.ts");
    const modScreen = readRepoFile("src/modules/moderator/components/ModeratorScreen.tsx");

    expect(adminPage).toContain("if (!scope || scope.isFrozen)");
    expect(adminPage).toContain("serverFareComplaints={[]}");
    expect(adminPage).toContain("serverGeneralComplaints={[]}");
    expect(modPage).toContain("if (!isMod)");
    expect(modPage).toContain("fetchModeratorFareComplaints()");
    expect(modPage).toContain("fetchModeratorGeneralComplaints()");

    expect(transportActions).toContain('revalidatePath("/admin")');
    expect(transportActions).toContain('revalidatePath("/moderator")');
    expect(complaintsActions).toContain('revalidatePath("/admin")');
    expect(complaintsActions).toContain('revalidatePath("/moderator")');
    expect(modScreen).toContain("ComplaintsModerationPanel");
    expect(modScreen).toContain('setActiveTab("audit")');
  });
});
