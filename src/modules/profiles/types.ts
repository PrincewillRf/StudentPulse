/**
 * Types owned by the profiles module.
 * Mirrors supabase/migrations/0002_profiles.sql.
 */

export type StudyLevel = 100 | 200 | 300 | 400 | 500;

export const STUDY_LEVELS: readonly StudyLevel[] = [100, 200, 300, 400, 500];

export type NameReviewStatus = "unreviewed" | "reviewed";

export interface FacultyRecord {
  id: string;
  campusId: string;
  name: string;
  normalizedName: string;
  reviewStatus: NameReviewStatus;
}

export interface DepartmentRecord {
  id: string;
  campusId: string;
  facultyId: string | null;
  name: string;
  normalizedName: string;
  reviewStatus: NameReviewStatus;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  homeCampusId: string | null;
  facultyId: string | null;
  departmentId: string | null;
  level: StudyLevel | null;
  matricNumber: string | null;
  homeCampusPromptDismissed: boolean;
  isDeleted: boolean;
  lastActiveAt: string | null;
}

export interface PublicProfileSummary {
  userId: string;
  displayName: string;
  hasEbsuBadge: boolean;
  homeCampusId: string | null;
  level: StudyLevel | null;
}

export interface NameSuggestion<T extends { id: string; name: string }> {
  record: T;
  score: number;
  reason: "exact" | "prefix" | "alias" | "similar";
}
