import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("GAP-05 public student mini-profile — privacy-safe data layer", () => {
  const service = readRepoFile("src/modules/profiles/profiles-service.ts");

  it("exposes a single-profile reader built on the public directory", () => {
    expect(service).toContain("export async function fetchPublicStudentProfile");
    // Reuses the same privacy-safe batch reader rather than querying the private table.
    const fnStart = service.indexOf("export async function fetchPublicStudentProfile");
    const fnBody = service.slice(fnStart, fnStart + 600);
    expect(fnBody).toContain("fetchPublicDisplayNames([cleanId])");
  });

  it("only selects the five public directory columns (never email/matric values)", () => {
    expect(service).toContain(
      '"user_id, display_name, has_ebsu_badge, home_campus_id, level"'
    );
  });

  it("adds a public-posts-by-author feed query on the public view", () => {
    const feed = readRepoFile("src/modules/feed/feed-service.ts");
    expect(feed).toContain("export async function fetchPublicPostsByAuthor");
    const start = feed.indexOf("export async function fetchPublicPostsByAuthor");
    const body = feed.slice(start, start + 1400);
    expect(body).toContain('.from("feed_public_posts")');
    expect(body).toContain('.eq("author_id", cleanId)');
    expect(body).toContain('.is("removed_at", null)');
    expect(body).toContain('.eq("is_hidden_by_reports", false)');
    // Reuses the enriched mapper so contact masking/photo signing stay consistent.
    expect(body).toContain("hydrateFeedRows(");
  });
});

describe("GAP-05 /users/[id] route", () => {
  const page = readRepoFile("src/app/users/[id]/page.tsx");

  it("composes profile, public posts, campus Follow and gated Yarn actions", () => {
    expect(page).toContain("fetchPublicStudentProfile(id)");
    expect(page).toContain("fetchPublicPostsByAuthor(id)");
    expect(page).toContain("fetchMyFollowLookupSets()");
    expect(page).toContain("<FollowButton");
    expect(page).toContain('targetType="campus"');
    expect(page).toContain("<YarnInlineButton");
    expect(page).toContain("yarnEnabled={yarnEnabled}");
  });

  it("keeps the mini-profile to public data and handles missing/deleted users", () => {
    // Never reads the private profiles table or matric/email columns directly.
    expect(page).not.toContain("profiles_profiles");
    expect(page).not.toContain("matric_number");
    expect(page).not.toContain(".email");
    expect(page).toContain("notFound()");
    expect(page).toContain('"Deleted student"');
  });

  it("links feed discussion authors to their mini-profile", () => {
    const card = readRepoFile("src/modules/feed/components/PostCard.tsx");
    expect(card).toContain("href={`/users/${post.authorId}`}");
  });
});
