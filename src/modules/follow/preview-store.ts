import type { FollowRecord, NotificationRecord } from "./types";

/**
 * Sample follow & notification data used ONLY when .env.local is not connected.
 */

export const SEED_PREVIEW_FOLLOWS: FollowRecord[] = [
  {
    id: "preview-fol-1",
    targetType: "campus",
    targetId: "permsite",
    label: "Permsite",
    createdAt: "2026-12-26T10:00:00Z",
  },
  {
    id: "preview-fol-2",
    targetType: "level",
    targetId: "200",
    label: "200L",
    createdAt: "2026-12-26T10:05:00Z",
  },
];

export const SEED_PREVIEW_NOTIFICATIONS: NotificationRecord[] = [
  {
    id: "preview-notif-1",
    kind: "system",
    title: "Pick your campus & department",
    body: "Follow Permsite, Ishieke, Presco, or CAS plus your department and level to filter your For you feed.",
    linkPath: "/",
    isRead: false,
    createdAt: "2026-12-27T08:00:00Z",
  },
];
