/**
 * Types owned by the feed module.
 * Mirrors supabase/migrations/0003_feed.sql.
 */

export type PostType = "notice" | "event" | "deal" | "lost" | "other";

export const POST_TYPE_META: readonly {
  id: PostType;
  label: string;
  hint: string;
}[] = [
  { id: "notice", label: "Notice", hint: "Exams, fees, registration" },
  { id: "event", label: "Event", hint: "Talks, hangouts, shows" },
  { id: "deal", label: "Deal", hint: "Discounts, promos, offers" },
  { id: "lost", label: "Lost", hint: "Lost or found items" },
  { id: "other", label: "Other", hint: "General campus updates" },
] as const;

export type LostKind = "lost" | "found";

export const MAX_POST_BODY_LENGTH = 500;

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  type: PostType;
  body: string;

  /** Optional "Where" — where it happens (separate from "For:" audience). */
  whereCampusId: string | null;
  whereSpot: string | null;

  /** Event fields */
  eventDate: string | null;
  eventTime: string | null;
  eventEndDate: string | null;
  eventVenue: string | null;

  /** Lost/Found fields (contact masked from guests). */
  lostKind: LostKind | null;
  lostDate: string | null;
  lostContact: string | null;

  /** Audience ("For:") — who it is for. */
  isAllCampuses: boolean;
  audienceCampuses: string[];
  narrowFacultyId: string | null;
  narrowFacultyName: string | null;
  narrowDepartmentId: string | null;
  narrowDepartmentName: string | null;
  narrowLevels: number[];

  hasPhoto: boolean;
  /** Short-lived signed URLs from private feed-photos bucket (logged-in users only). */
  photoUrls?: string[];
  reportCount: number;
  isHiddenByReports: boolean;
  removedAt: string | null;
  removalSource: "author_delete" | "admin_hide" | "moderator_hide" | null;
  createdAt: string;
  updatedAt: string;

  /** Confirm / Dispute signal (Notice posts only). */
  confirmCount?: number;
  disputeCount?: number;
  myVote?: NoticeVoteChoice | null;
  myVoteChangesRemaining?: number;
}

export type NoticeVoteChoice = "confirm" | "dispute";

export interface NoticeVoteSummary {
  confirmCount: number;
  disputeCount: number;
  totalVotes: number;
  isDisputed: boolean;
  myVote: NoticeVoteChoice | null;
  changesUsedToday?: number;
  changesRemaining?: number;
}

export interface DisputedNoticeItem {
  postId: string;
  body: string;
  whereCampusId: string | null;
  isAllCampuses: boolean;
  audienceCampuses: string[];
  confirmCount: number;
  disputeCount: number;
  totalVotes: number;
  createdAt: string;
}

export interface CreatePostInput {
  type: PostType;
  body: string;
  whereCampusId?: string | null;
  whereSpot?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  eventEndDate?: string | null;
  eventVenue?: string | null;
  lostKind?: LostKind | null;
  lostDate?: string | null;
  lostContact?: string | null;
  isAllCampuses: boolean;
  audienceCampuses: string[];
  narrowFacultyId?: string | null;
  narrowDepartmentId?: string | null;
  narrowLevels?: number[];
}

export interface FeedFilter {
  tab: string; // "all" | "my-campus" | "for-you" | campus id
  homeCampusId: string | null;
  facultyId: string | null;
  departmentId: string | null;
  searchQuery: string;
}

export interface FeedCursor {
  createdAt: string;
  id: string;
}

export interface FeedQueryOptions {
  limit?: number;
  cursor?: FeedCursor | null;
  /** Campus ID filter (includes posts marked is_all_campuses = true). */
  campusId?: string | null;
  type?: PostType | null;
  facultyId?: string | null;
  departmentId?: string | null;
  searchQuery?: string | null;
}

export interface FeedPageResult {
  posts: FeedPost[];
  nextCursor: FeedCursor | null;
  hasMore: boolean;
}

