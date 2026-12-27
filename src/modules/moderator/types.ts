import type { TempGrantDurationHours, TempGrantStatus } from "@/modules/core/types";

export const AUDIT_PAGE_SIZE = 15;

export interface ModeratorModuleRow {
  id: string;
  label: string;
  description: string;
  isEnabled: boolean;
  permissionSlot: string;
  settings: Record<string, unknown>;
}

export interface ModeratorAdminRow {
  userId: string;
  displayName: string;
  role: "admin" | "moderator";
  campuses: string[];
  modules: string[];
  expiresAt: string | null;
  isFrozen: boolean;
  frozenAt: string | null;
  dailyRequestLimit: number;
  weeklyRequestLimit: number;
  requestsLast24h: number;
  requestsLast7d: number;
  lastActiveAt: string | null;
}

export interface ModeratorTempGrantRow {
  grantId: string;
  adminId: string;
  adminName: string;
  privilege: string;
  reason: string;
  status: TempGrantStatus;
  durationHours: TempGrantDurationHours | null;
  expiresAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  requestsLast24h: number;
  requestsLast7d: number;
  dailyLimit: number;
  weeklyLimit: number;
}

export interface ModeratorAuditRow {
  logId: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetModule: string;
  targetTable: string | null;
  targetId: string | null;
  campusId: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  isReversible: boolean;
  note: string | null;
  createdAt: string;
  totalCount: number;
}

export interface RollbackPreviewCounts {
  posts: number;
  comments: number;
  fareComplaints: number;
  places: number;
  complaints: number;
  nameEdits: number;
  total: number;
}

export interface PurgePreviewCounts {
  posts: number;
  comments: number;
  fareComplaints: number;
  places: number;
  reviews: number;
  complaints: number;
}

export interface EscalatedComplaintRow {
  complaintId: string;
  campusId: string;
  category: string;
  body: string;
  isAnonymous: boolean;
  status: string;
  escalationNote: string | null;
  escalatedAt: string | null;
  removedAt: string | null;
}

export interface PrivateLookupResult {
  userId: string;
  email: string | null;
  matricNumber: string | null;
}
