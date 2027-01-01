import type { ComplaintModerationRecord } from "@/modules/complaints/types";
import type { DisputedNoticeItem } from "@/modules/feed/types";
import type { ModerationReportGroup } from "@/modules/reports/types";
import type { FareComplaintModerationRecord } from "@/modules/transport/types";
import type { AdminReportQueueItem, AdminScopeBannerInfo } from "./types";

/**
 * Browser-only sample admin queue used ONLY when .env.local is absent.
 * Allows testing scoped Hide/Keep actions, disputed notices (separate badge),
 * and faculty/department rename & merge before Supabase dev keys are connected.
 */

export const PREVIEW_ADMIN_SCOPE: AdminScopeBannerInfo = {
  role: "admin",
  campuses: ["permsite", "ishieke"],
  modules: ["feed", "comments", "reports", "profiles", "transport", "complaints"],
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

export const SEED_PREVIEW_FARE_COMPLAINTS: FareComplaintModerationRecord[] = [
  {
    id: "fare-seed-hidden-1",
    routeId: "permsite-ishieke",
    routeLabel: "Permsite–Ishieke",
    authorName: "Ngozi",
    amountCharged: 500,
    note: "Shuttle driver charged ₦500 at 7:30am despite usual ₦300 fare.",
    createdAt: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    removedAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
    removedReason: "False info",
    removalSource: "admin_hide",
  },
  {
    id: "fare-seed-visible-1",
    routeId: "permsite-presco",
    routeLabel: "Permsite–Presco",
    authorName: "Emeka",
    amountCharged: 400,
    note: "Afternoon bus refused change from ₦500 note near Presco junction.",
    createdAt: new Date(Date.now() - 180 * 60 * 1000).toISOString(),
    removedAt: null,
    removedReason: null,
    removalSource: null,
  },
];

export const SEED_PREVIEW_GENERAL_COMPLAINTS: ComplaintModerationRecord[] = [
  {
    id: "gen-seed-hidden-1",
    publicAuthorId: null,
    authorLabel: "Anonymous",
    category: "Hostel",
    campusId: "permsite",
    body: "Water pump behind Hostel B has not worked for 3 days.",
    isAnonymous: true,
    status: "open",
    escalatedToModerator: false,
    escalationNote: null,
    plusoneCount: 14,
    removedAt: new Date(Date.now() - 50 * 60 * 1000).toISOString(),
    removedReason: "Spam",
    removalSource: "admin_hide",
    createdAt: new Date(Date.now() - 240 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 50 * 60 * 1000).toISOString(),
  },
  {
    id: "gen-seed-visible-1",
    publicAuthorId: "preview-user-2",
    authorLabel: "Adaeze",
    category: "Facilities",
    campusId: "ishieke",
    body: "Lecture hall fan switch sparks when turned on during morning classes.",
    isAnonymous: false,
    status: "looking_at",
    escalatedToModerator: true,
    escalationNote: "Needs maintenance follow-up",
    plusoneCount: 9,
    removedAt: null,
    removedReason: null,
    removalSource: null,
    createdAt: new Date(Date.now() - 360 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 180 * 60 * 1000).toISOString(),
  },
];

