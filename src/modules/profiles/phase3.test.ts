import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Phase 3: /me profile redesign & Danger Zone", () => {
  const screen = readRepoFile("src/modules/profiles/components/ProfileScreen.tsx");
  const actions = readRepoFile("src/modules/profiles/profiles-actions.ts");

  it("keeps profile edit form collapsed by default and collapses after saving", () => {
    expect(screen).toContain("useState(false);\n  const [settingsOpen, setSettingsOpen] = useState(false);");
    expect(screen).toContain("Edit profile");
    expect(screen).toContain("setIsEditingProfile(false);");
    expect(screen).toContain("cancelEditProfile");
  });

  it("moves account email and Delete account into Account settings / Danger Zone", () => {
    const settingsIdx = screen.indexOf("Account settings &amp; privacy");
    const emailIdx = screen.indexOf("user?.email");
    const dangerIdx = screen.indexOf("Danger Zone\n");
    const deleteBtnIdx = screen.indexOf("Delete account");
    expect(settingsIdx).toBeGreaterThan(-1);
    expect(emailIdx).toBeGreaterThan(settingsIdx);
    expect(dangerIdx).toBeGreaterThan(settingsIdx);
    expect(deleteBtnIdx).toBeGreaterThan(dangerIdx);
  });

  it("requires explicit DELETE confirmation and password reauthentication server-side", () => {
    expect(actions).toContain('input.confirmText.trim() !== "DELETE"');
    expect(actions).toContain("signInWithPassword");
    const reauthIdx = actions.indexOf("signInWithPassword");
    const rpcIdx = actions.indexOf("profiles_anonymize_own_account");
    expect(reauthIdx).toBeGreaterThan(-1);
    expect(rpcIdx).toBeGreaterThan(reauthIdx);
  });
});

describe("Phase 3: display-name propagation & anonymity", () => {
  it("revalidates all display-name-bearing routes on saveProfileAction", () => {
    const actions = readRepoFile("src/modules/profiles/profiles-actions.ts");
    for (const p of [
      'revalidatePath("/me")',
      'revalidatePath("/me/posts")',
      'revalidatePath("/me/saved")',
      'revalidatePath("/")',
      'revalidatePath("/posts", "layout")',
      'revalidatePath("/places", "layout")',
      'revalidatePath("/transport", "layout")',
      'revalidatePath("/complaints")',
      'revalidatePath("/notifications")',
      'revalidatePath("/admin")',
      'revalidatePath("/moderator")',
    ]) {
      expect(actions).toContain(p);
    }
  });

  it("keeps activity tables free of display-name snapshot columns", () => {
    const migrations = [
      "supabase/migrations/0003_feed.sql",
      "supabase/migrations/0004_comments_reports.sql",
      "supabase/migrations/0007_transport.sql",
      "supabase/migrations/0010_places.sql",
      "supabase/migrations/0011_complaints.sql",
    ];
    for (const m of migrations) {
      const sql = readRepoFile(m);
      const tableDefs = sql.match(/CREATE TABLE[\s\S]*?\);/gi) ?? [];
      for (const def of tableDefs) {
        expect(def, `${m} table should not snapshot author_name`).not.toMatch(/\bauthor_name\s+text\b/i);
        expect(def, `${m} table should not snapshot display_name`).not.toMatch(/\bdisplay_name\s+text\b/i);
      }
    }
  });

  it("masks anonymous complaint identities before display-name lookup", () => {
    const complaints = readRepoFile("src/modules/complaints/complaints-service.ts");
    expect(complaints).toContain(".filter((r) => !r.is_anonymous && r.public_author_id)");
    expect(complaints).toContain("publicAuthorId: row.is_anonymous ? null : row.public_author_id");
  });
});
