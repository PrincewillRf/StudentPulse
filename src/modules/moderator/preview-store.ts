import type {
  ModeratorAdminRow,
  ModeratorAuditRow,
  ModeratorModuleRow,
  ModeratorTempGrantRow,
} from "./types";

/**
 * Sample data used ONLY when .env.local (Supabase) is not connected.
 */

export const SEED_PREVIEW_MODULES: ModeratorModuleRow[] = [
  { id: "core", label: "Core", description: "Login, roles, scopes, module switches, audit log", isEnabled: true, permissionSlot: "core.manage", settings: {} },
  { id: "profiles", label: "Profiles", description: "Profiles, home campus, faculty/department records", isEnabled: true, permissionSlot: "profiles.manage", settings: {} },
  { id: "feed", label: "Feed", description: "Campus updates feed, posting, Confirm/Dispute voting", isEnabled: true, permissionSlot: "feed.moderate", settings: {} },
  { id: "comments", label: "Comments", description: "Nested replies, poster hide, comment reports", isEnabled: true, permissionSlot: "comments.moderate", settings: {} },
  { id: "reports", label: "Reports", description: "Cross-module abuse reporting queue", isEnabled: true, permissionSlot: "reports.moderate", settings: {} },
  { id: "transport", label: "Transport", description: "Inter-campus fare board, polls, fare complaints", isEnabled: true, permissionSlot: "transport.manage", settings: {} },
  { id: "places", label: "Places", description: "Local directory, confirmations, reviews", isEnabled: true, permissionSlot: "places.moderate", settings: {} },
  { id: "complaints", label: "Complaints", description: "Fares & General complaints with optional anonymity", isEnabled: true, permissionSlot: "complaints.moderate", settings: {} },
  { id: "follow", label: "Follow", description: "Follows, For you feed, notifications", isEnabled: true, permissionSlot: "follow.manage", settings: {} },
  { id: "admin", label: "Admin", description: "Scoped admin moderation console", isEnabled: true, permissionSlot: "admin.access", settings: {} },
  { id: "moderator", label: "Moderator", description: "Moderator governance console", isEnabled: true, permissionSlot: "moderator.access", settings: {} },
  { id: "messages", label: "Messages", description: "Reserved for future direct messaging (unbuilt in v1)", isEnabled: false, permissionSlot: "messages.moderate", settings: {} },
];

export const SEED_PREVIEW_ADMINS: ModeratorAdminRow[] = [
  {
    userId: "preview-mod-1",
    displayName: "Owner Moderator",
    role: "moderator",
    campuses: ["permsite", "ishieke", "presco", "cas"],
    modules: ["core", "profiles", "feed", "comments", "reports", "transport"],
    expiresAt: null,
    isFrozen: false,
    frozenAt: null,
    dailyRequestLimit: 3,
    weeklyRequestLimit: 20,
    requestsLast24h: 0,
    requestsLast7d: 0,
    lastActiveAt: null,
  },
  {
    userId: "preview-admin-1",
    displayName: "Chidi (Preview Admin)",
    role: "admin",
    campuses: ["permsite"],
    modules: ["feed", "reports", "profiles"],
    expiresAt: null,
    isFrozen: false,
    frozenAt: null,
    dailyRequestLimit: 3,
    weeklyRequestLimit: 20,
    requestsLast24h: 3,
    requestsLast7d: 7,
    lastActiveAt: null,
  },
];

export const SEED_PREVIEW_GRANTS: ModeratorTempGrantRow[] = [
  {
    grantId: "preview-grant-1",
    adminId: "preview-admin-1",
    adminName: "Chidi (Preview Admin)",
    privilege: "send_password_reset",
    reason: "Student locked out before exam registration",
    status: "pending",
    durationHours: null,
    expiresAt: null,
    reviewNote: null,
    createdAt: "2026-12-26T18:00:00Z",
    reviewedAt: null,
    requestsLast24h: 3,
    requestsLast7d: 7,
    dailyLimit: 3,
    weeklyLimit: 20,
  },
];

export const SEED_PREVIEW_AUDIT: ModeratorAuditRow[] = [
  {
    logId: "preview-log-1",
    actorId: "preview-admin-1",
    actorName: "Chidi (Preview Admin)",
    actorRole: "admin",
    action: "hide_post",
    targetModule: "reports",
    targetTable: "feed_posts",
    targetId: "post-101",
    campusId: "permsite",
    beforeState: { removed_at: null, removed_reason: null },
    afterState: { removed_at: "2026-12-26T17:15:00Z", removed_reason: "Spam" },
    isReversible: true,
    note: "Spam",
    createdAt: "2026-12-26T17:15:00Z",
    totalCount: 2,
  },
  {
    logId: "preview-log-2",
    actorId: "preview-mod-1",
    actorName: "Owner Moderator",
    actorRole: "moderator",
    action: "view_private_contact",
    targetModule: "profiles",
    targetTable: "profiles_profiles",
    targetId: "preview-user-9",
    campusId: "permsite",
    beforeState: null,
    afterState: { fields_viewed: ["email", "matric_number"] },
    isReversible: false,
    note: "Abuse investigation check",
    createdAt: "2026-12-26T16:10:00Z",
    totalCount: 2,
  },
];
