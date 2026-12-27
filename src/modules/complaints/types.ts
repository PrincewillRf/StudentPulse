export const COMPLAINT_CATEGORIES = [
  "Transport",
  "Hostel",
  "Facilities",
  "Other",
] as const;

export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export type ComplaintStatus = "open" | "looking_at" | "resolved";

export interface ComplaintRecord {
  id: string;
  publicAuthorId: string | null;
  authorLabel: string;
  category: ComplaintCategory;
  campusId: string;
  body: string;
  isAnonymous: boolean;
  status: ComplaintStatus;
  escalatedToModerator: boolean;
  plusoneCount: number;
  hasMyPlusone: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnonymousAuthorLookupResult {
  complaintId: string;
  authorId: string;
  displayName: string;
  email: string | null;
  isAnonymous: boolean;
}
