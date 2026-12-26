import type { FeedPost } from "./types";

/**
 * Browser-only sample posts used ONLY when .env.local (Supabase) is absent.
 * Lets the owner test compact cards, Today bar, shuffling, faculty/dept filters,
 * posting, previewing, edit/delete, and Lost contact masking right away.
 */

export const PREVIEW_POSTS_KEY = "studentpulse_preview_posts_v1";

export const SEED_PREVIEW_POSTS: FeedPost[] = [
  {
    id: "post-seed-1",
    authorId: "author-1",
    authorName: "Chidi E.",
    type: "notice",
    body: "CSC 201 continuous assessment test is scheduled for Monday at 9am. Bring your faculty ID and check the department noticeboard for your hall.",
    whereCampusId: "permsite",
    whereSpot: "Science Auditorium",
    eventDate: null,
    eventTime: null,
    eventEndDate: null,
    eventVenue: null,
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: false,
    audienceCampuses: ["permsite"],
    narrowFacultyId: "fac-sci-perm",
    narrowFacultyName: "Faculty of Science",
    narrowDepartmentId: "dept-csc-perm",
    narrowDepartmentName: "Computer Science",
    narrowLevels: [200],
    hasPhoto: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "post-seed-2",
    authorId: "author-2",
    authorName: "Ngozi A.",
    type: "event",
    body: "Open student tech & study skills meetup hosted at Ishieke. Students from all four campuses are welcome.",
    whereCampusId: "ishieke",
    whereSpot: "Education Complex Hall B",
    eventDate: "2026-12-30",
    eventTime: "2:00 PM",
    eventEndDate: null,
    eventVenue: "Hall B, Ishieke",
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: true,
    audienceCampuses: [],
    narrowFacultyId: null,
    narrowFacultyName: null,
    narrowDepartmentId: null,
    narrowDepartmentName: null,
    narrowLevels: [],
    hasPhoto: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "post-seed-3",
    authorId: "author-3",
    authorName: "Emeka O.",
    type: "lost",
    body: "Found a black student wallet near the Presco main gate shuttle stop. Describe the card inside to claim it.",
    whereCampusId: "presco",
    whereSpot: "Main gate shuttle stop",
    eventDate: null,
    eventTime: null,
    eventEndDate: null,
    eventVenue: null,
    lostKind: "found",
    lostDate: "2026-12-26",
    lostContact: "0803-000-0199 (WhatsApp only)",
    isAllCampuses: false,
    audienceCampuses: ["presco"],
    narrowFacultyId: null,
    narrowFacultyName: null,
    narrowDepartmentId: null,
    narrowDepartmentName: null,
    narrowLevels: [],
    hasPhoto: true,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "post-seed-4",
    authorId: "preview-user",
    authorName: "Preview Student",
    type: "deal",
    body: "Photocopying and spiral binding discount at the corner print shop opposite CAS library this week.",
    whereCampusId: "cas",
    whereSpot: "Opposite CAS library",
    eventDate: null,
    eventTime: null,
    eventEndDate: null,
    eventVenue: null,
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: false,
    audienceCampuses: ["cas"],
    narrowFacultyId: null,
    narrowFacultyName: null,
    narrowDepartmentId: null,
    narrowDepartmentName: null,
    narrowLevels: [],
    hasPhoto: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString(),
  },
];

export function loadPreviewPosts(): FeedPost[] {
  if (typeof window === "undefined") return SEED_PREVIEW_POSTS;
  try {
    const raw = window.localStorage.getItem(PREVIEW_POSTS_KEY);
    if (!raw) return SEED_PREVIEW_POSTS;
    const parsed = JSON.parse(raw) as FeedPost[];
    return Array.isArray(parsed) ? parsed : SEED_PREVIEW_POSTS;
  } catch {
    return SEED_PREVIEW_POSTS;
  }
}

export function savePreviewPosts(posts: FeedPost[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREVIEW_POSTS_KEY, JSON.stringify(posts));
  } catch {
    // Ignore storage quota / privacy mode errors in preview mode.
  }
}
