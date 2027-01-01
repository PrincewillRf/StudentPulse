/**
 * Types and constants owned by the transport module.
 * Mirrors supabase/migrations/0007_transport.sql.
 */

export const MIN_VOTES_FOR_FARE = 5;
export const FARE_WINDOW_DAYS = 7;
export const MIN_FARE_NAIRA = 50;
export const MAX_FARE_NAIRA = 50000;

export interface TransportRoute {
  id: string;
  fromCampusId: string;
  toCampusId: string;
  label: string;
  sortOrder: number;
}

export const DEFAULT_TRANSPORT_ROUTES: readonly TransportRoute[] = [
  { id: "permsite-ishieke", fromCampusId: "permsite", toCampusId: "ishieke", label: "Permsite–Ishieke", sortOrder: 1 },
  { id: "permsite-presco", fromCampusId: "permsite", toCampusId: "presco", label: "Permsite–Presco", sortOrder: 2 },
  { id: "permsite-cas", fromCampusId: "permsite", toCampusId: "cas", label: "Permsite–CAS", sortOrder: 3 },
  { id: "ishieke-presco", fromCampusId: "ishieke", toCampusId: "presco", label: "Ishieke–Presco", sortOrder: 4 },
  { id: "ishieke-cas", fromCampusId: "ishieke", toCampusId: "cas", label: "Ishieke–CAS", sortOrder: 5 },
  { id: "presco-cas", fromCampusId: "presco", toCampusId: "cas", label: "Presco–CAS", sortOrder: 6 },
] as const;

export interface TransportVoteRecord {
  id: string;
  routeId: string;
  amountNaira: number;
  voteDate: string;
  createdAt: string;
}

export interface FareSpreadBucket {
  amountNaira: number;
  count: number;
  isOutlier: boolean;
}

export interface RouteFareSummary {
  route: TransportRoute;
  currentFare: number | null;
  voteCount: number;
  ignoredOutliers: number;
  previousFare: number | null;
  weeklyDelta: number | null;
  deltaLabel: string | null;
  deltaDirection: "up" | "down" | "flat" | null;
  spread: FareSpreadBucket[];
  hasEnoughVotes: boolean;
}

export type ComplaintRemovalSource = "author_delete" | "admin_hide" | "moderator_hide";

export interface FareComplaintRecord {
  id: string;
  routeId: string;
  routeLabel: string;
  authorName: string;
  amountCharged: number;
  note: string;
  createdAt: string;
}

export interface FareComplaintModerationRecord extends FareComplaintRecord {
  removedAt: string | null;
  removedReason: string | null;
  removalSource: ComplaintRemovalSource | null;
}

