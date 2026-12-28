import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mapReportSubmissionError, validateReportInput } from "./validation";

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

describe("Phase 2: feed privacy & deleted posts", () => {
  it("does not display signed-in user email on the feed bar", () => {
    const feedScreen = readRepoFile("src/modules/feed/components/FeedScreen.tsx");
    expect(feedScreen).not.toContain("Signed in as ${user?.email}");
    expect(feedScreen).not.toContain("user?.email");
  });

  it("excludes soft-deleted posts from My Posts and post detail", () => {
    const feedService = readRepoFile("src/modules/feed/feed-service.ts");
    expect(feedService).toContain('.eq("author_id", userData.user.id)');
    const myPostsStart = feedService.indexOf("export async function fetchMyPosts");
    const myPostsEnd = feedService.indexOf("export async function fetchFeedPostsByIds");
    const myPostsBlock = feedService.slice(myPostsStart, myPostsEnd);
    expect(myPostsBlock).toContain('.is("removed_at", null)');

    const detailStart = feedService.indexOf("export async function fetchFeedPostById");
    const detailEnd = feedService.indexOf("export async function fetchDisputedNotices");
    const detailBlock = feedService.slice(detailStart, detailEnd);
    expect(detailBlock).toContain('.is("removed_at", null)');

    const myPostsPage = readRepoFile("src/app/me/posts/page.tsx");
    expect(myPostsPage).toContain("posts.filter((post) => !post.removedAt)");
    expect(myPostsPage).not.toContain("Hidden after reports (under review)");

    const postDetailView = readRepoFile("src/modules/feed/components/PostDetailView.tsx");
    expect(postDetailView).toContain("if (!post || post.removedAt)");

    const feedActions = readRepoFile("src/modules/feed/feed-actions.ts");
    expect(feedActions).toContain('revalidatePath("/me/posts")');
  });
});

describe("Phase 2: auth confirmation callback", () => {
  it("supports PKCE code, token_hash OTP verification, and existing-session recovery", () => {
    const callback = readRepoFile("src/app/auth/callback/route.ts");
    expect(callback).toContain("exchangeCodeForSession(code)");
    expect(callback).toContain("verifyOtp({");
    expect(callback).toContain("ALLOWED_OTP_TYPES");
    expect(callback).toContain("redirectIfAlreadySignedIn");
    expect(callback).toContain("sanitizeReturnPath");
  });

  it("provides clear recovery copy without reflecting raw error descriptions", () => {
    const authForms = readRepoFile("src/modules/core/components/AuthForms.tsx");
    expect(authForms).toContain('authError === "link_used_or_invalid"');
    expect(authForms).toContain("already be confirmed");
  });
});

describe("Phase 2: Places reporting & no auto-hide", () => {
  it("validates all 5 report target types", () => {
    for (const targetType of ["post", "comment", "place", "review", "complaint"] as const) {
      expect(
        validateReportInput({
          targetType,
          targetId: "00000000-0000-0000-0000-000000000001",
          reason: "False information",
          note: "Check details",
        }).ok
      ).toBe(true);
    }
  });

  it("maps places self-report, disabled module, missing target, and duplicate errors safely", () => {
    expect(
      mapReportSubmissionError({ code: "42501", message: "You cannot report a place you added." })
    ).toBe("You cannot report a place you added.");
    expect(
      mapReportSubmissionError({ code: "P0002", message: "Place not found." })
    ).toBe("This item could not be found. It may have already been removed.");
    expect(
      mapReportSubmissionError({ code: "23505", message: "duplicate key value violates unique constraint" })
    ).toBe("You have already reported this item. It is queued for review.");
    expect(
      mapReportSubmissionError({ code: "PGRST202", message: "Could not find function public.reports_submit" })
    ).toBe("Reporting is temporarily unavailable while database updates are pending.");
  });

  it("prevents place and review owners from seeing Report on their own items and keys dialog", () => {
    const placeDetail = readRepoFile("src/modules/places/components/PlaceDetailScreen.tsx");
    expect(placeDetail).toContain("{!isOwner ? (");
    expect(placeDetail).toContain("!(user && rv.authorId === user.id)");
    expect(placeDetail).toContain("key={`${reportTarget.type}-${reportTarget.id}`}");
  });

  it("wires shared grouped ReportQueueList into both Admin and Moderator consoles", () => {
    const adminScreen = readRepoFile("src/modules/admin/components/AdminScreen.tsx");
    const modScreen = readRepoFile("src/modules/moderator/components/ModeratorScreen.tsx");
    const modPage = readRepoFile("src/app/moderator/page.tsx");
    expect(adminScreen).toContain("ReportQueueList");
    expect(modScreen).toContain("ReportQueueList");
    expect(modScreen).toContain('{ id: "reports", label: "Reports" }');
    expect(modPage).toContain('fetchModerationReportGroups("open")');
  });

  it("removes auto-hide wording from ReportDialog, PostDetailView, and CommentsSection", () => {
    const dialog = readRepoFile("src/modules/reports/components/ReportDialog.tsx");
    const postDetail = readRepoFile("src/modules/feed/components/PostDetailView.tsx");
    const comments = readRepoFile("src/modules/comments/components/CommentsSection.tsx");
    expect(dialog).not.toContain("auto-hide");
    expect(dialog).toContain("does not automatically hide it");
    expect(postDetail).not.toContain("received 3 reports");
    expect(comments).not.toContain("isHiddenByReports: true");
  });
});

describe("Phase 2: migration 0016 SQL contracts", () => {
  const sql0016 = readRepoFile(
    "supabase/migrations/0016_phase2_reports_and_cleanup.sql"
  );

  it("removes 3-report auto-hide and returns already_reported in reports_submit", () => {
    const body = extractSqlFunctionBody(sql0016, "reports_submit");
    expect(body).not.toContain("v_count >= 3");
    expect(body).not.toContain("is_hidden_by_reports =");
    expect(body).toContain("'already_reported', v_already_reported");
    expect(body).toContain("'auto_hidden', false");
    expect(body).toContain("You cannot report a place you added.");
    expect(body).toContain("RETURNING id INTO v_inserted_id");
  });

  it("deduplicates admin_list_open_reports and gates moderation_list_report_groups auth first", () => {
    const legacy = extractSqlFunctionBody(sql0016, "admin_list_open_reports");
    expect(legacy).toContain("DISTINCT ON (r.target_type, r.target_id)");
    expect(legacy).toContain("core_is_active_admin(NULL, 'reports')");

    const grouped = extractSqlFunctionBody(sql0016, "moderation_list_report_groups");
    const authIdx = grouped.indexOf("core_is_active_admin(NULL, 'reports')");
    const queryIdx = grouped.indexOf("FROM public.reports_reports");
    expect(authIdx).toBeGreaterThan(-1);
    expect(queryIdx).toBeGreaterThan(-1);
    expect(authIdx).toBeLessThan(queryIdx);
    expect(grouped).toContain("individual_reports");
    expect(grouped).toContain("previous_actions");
    expect(grouped).toContain("view_anonymous_complaint_author");
  });

  it("pins search_path = '' and revokes EXECUTE from PUBLIC and anon", () => {
    const fnCount = (sql0016.match(/^SECURITY DEFINER$/gm) ?? []).length;
    const pinnedCount = (sql0016.match(/^SET search_path = ''$/gm) ?? []).length;
    expect(fnCount).toBe(3);
    expect(pinnedCount).toBe(3);
    expect(sql0016).toContain(
      "REVOKE EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) FROM PUBLIC, anon;"
    );
    expect(sql0016).toContain(
      "REVOKE EXECUTE ON FUNCTION public.admin_list_open_reports() FROM PUBLIC, anon;"
    );
    expect(sql0016).toContain(
      "REVOKE EXECUTE ON FUNCTION public.moderation_list_report_groups(text) FROM PUBLIC, anon;"
    );
  });
});
