export const FOLLOW_TARGET_TYPES = [
  "department",
  "level",
  "campus",
  "place",
  "post",
] as const;

export type FollowTargetType = (typeof FOLLOW_TARGET_TYPES)[number];

export interface FollowRecord {
  id: string;
  targetType: FollowTargetType;
  targetId: string;
  label: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  kind: "info" | "post" | "place" | "report" | "system";
  title: string;
  body: string;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface FollowLookupSets {
  campuses: string[];
  departments: string[];
  levels: number[];
  places: string[];
  posts: string[];
}
