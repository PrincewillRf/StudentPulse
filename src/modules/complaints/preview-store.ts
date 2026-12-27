import type { ComplaintRecord } from "./types";

/**
 * Sample General complaints used ONLY when .env.local (Supabase) is not connected.
 */
export const SEED_PREVIEW_COMPLAINTS: ComplaintRecord[] = [
  {
    id: "preview-cmp-1",
    publicAuthorId: null,
    authorLabel: "Anonymous",
    category: "Hostel",
    campusId: "permsite",
    body: "Water supply at the main block has been irregular for three days.",
    isAnonymous: true,
    status: "looking_at",
    escalatedToModerator: false,
    plusoneCount: 14,
    hasMyPlusone: false,
    createdAt: "2026-12-24T09:00:00Z",
    updatedAt: "2026-12-25T10:00:00Z",
  },
  {
    id: "preview-cmp-2",
    publicAuthorId: "preview-user-2",
    authorLabel: "Ngozi",
    category: "Facilities",
    campusId: "ishieke",
    body: "Two ceiling fans in Lecture Hall B are not working during afternoon classes.",
    isAnonymous: false,
    status: "open",
    escalatedToModerator: false,
    plusoneCount: 7,
    hasMyPlusone: false,
    createdAt: "2026-12-25T13:30:00Z",
    updatedAt: "2026-12-25T13:30:00Z",
  },
];
