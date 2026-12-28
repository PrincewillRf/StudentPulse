import type { DisputedNoticeItem } from "@/modules/feed/types";
import type { ModerationReportGroup } from "@/modules/reports/types";
import type { AdminReportQueueItem, AdminScopeBannerInfo } from "./types";

/**
 * Browser-only sample admin queue used ONLY when .env.local is absent.
 * Allows testing scoped Hide/Keep actions, disputed notices (separate badge),
 * and faculty/department rename & merge before Supabase dev keys are connected.
 */

export const PREVIEW_ADMIN_SCOPE: AdminScopeBannerInfo = {
  role: "admin",
  campuses: ["permsite", "ishieke"],
  modules: ["feed", "comments", "reports", "profiles"],
};

export const SEED_PREVIEW_REPORT_GROUPS: ModerationReportGroup[] = [
  {
    latestReportId: "rep-seed-1",
    targetType: "comment",
    targetId: "cmt-seed-5",
    campusId: "permsite",
    latestReason: "Spam",
    reportCount: 2,
    status: "open",
    previewText: "Check out this unrelated promo link.",
    isHidden: false,
    latestReportedAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    individualReports: [
      {
        reportId: "rep-seed-1",
        reporterId: "preview-r1",
        reporterName: "Student A",
        reason: "Spam",
        note: "Unrelated promotional link posted in replies.",
        status: "open",
        createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
      },
      {
        reportId: "rep-seed-1b",
        reporterId: "preview-r2",
        reporterName: "Student B",
        reason: "Other",
        note: "Repeated spam comment.",
        status: "open",
        createdAt: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
      },
    ],
    previousActions: [],
  },
  {
    latestReportId: "rep-seed-2",
    targetType: "post",
    targetId: "post-seed-out-of-scope",
    campusId: "cas",
    latestReason: "Abusive",
    reportCount: 1,
    status: "open",
    previewText: "Out of scope sample report for CAS campus.",
    isHidden: false,
    latestReportedAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
    individualReports: [
      {
        reportId: "rep-seed-2",
        reporterId: "preview-r3",
        reporterName: "Student C",
        reason: "Abusive",
        note: "CAS post — visible to moderators, hidden from a Permsite/Ishieke admin.",
        status: "open",
        createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
      },
    ],
    previousActions: [],
  },
];

export const SEED_PREVIEW_REPORTS: AdminReportQueueItem[] = [
  {
    reportId: "rep-seed-1",
    targetType: "comment",
    targetId: "cmt-seed-5",
    campusId: "permsite",
    reason: "Spam",
    note: "Unrelated promotional link posted in replies.",
    reporterCount: 2,
    previewText: "Check out this unrelated promo link.",
    isAutoHidden: false,
    createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  },
  {
    reportId: "rep-seed-2",
    targetType: "post",
    targetId: "post-seed-out-of-scope",
    campusId: "cas",
    reason: "Abusive",
    note: "CAS post — should stay hidden from a Permsite/Ishieke admin!",
    reporterCount: 1,
    previewText: "Out of scope sample report for CAS campus.",
    isAutoHidden: false,
    createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
  },
];

export const SEED_PREVIEW_DISPUTED: DisputedNoticeItem[] = [
  {
    postId: "post-seed-1",
    body: "CSC 201 continuous assessment test is scheduled for Monday at 9am. Bring your faculty ID.",
    whereCampusId: "permsite",
    isAllCampuses: false,
    audienceCampuses: ["permsite"],
    confirmCount: 2,
    disputeCount: 4,
    totalVotes: 6,
    createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
  },
];
