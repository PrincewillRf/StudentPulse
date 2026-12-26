import type { CommentRecord } from "./types";

/**
 * Browser-only sample comments used ONLY when .env.local (Supabase) is absent.
 * Includes a 3-level deep reply chain and one poster-hidden comment so
 * "Continue thread" and "show hidden (n)" can be tested immediately.
 */

const PREVIEW_COMMENTS_KEY = "studentpulse_preview_comments_v1";

export const SEED_PREVIEW_COMMENTS: CommentRecord[] = [
  {
    id: "cmt-seed-1",
    postId: "post-seed-1",
    parentId: null,
    authorId: "author-2",
    authorName: "Ngozi A.",
    body: "Thanks for the heads up! Has the venue list been pasted at the department yet?",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
  },
  {
    id: "cmt-seed-2",
    postId: "post-seed-1",
    parentId: "cmt-seed-1",
    authorId: "author-1",
    authorName: "Chidi E.",
    body: "Yes, pasted on the ground floor noticeboard near the HOD office.",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
  },
  {
    id: "cmt-seed-3",
    postId: "post-seed-1",
    parentId: "cmt-seed-2",
    authorId: "author-3",
    authorName: "Emeka O.",
    body: "Great, I will check after my 11am class and confirm here.",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: new Date(Date.now() - 50 * 60 * 1000).toISOString(),
  },
  {
    id: "cmt-seed-4",
    postId: "post-seed-4",
    parentId: null,
    authorId: "author-2",
    authorName: "Ngozi A.",
    body: "Confirming they still do spiral binding for less this week.",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
  },
  {
    id: "cmt-seed-5",
    postId: "post-seed-4",
    parentId: null,
    authorId: "author-9",
    authorName: "Spammer Demo",
    body: "Check out this unrelated promo link.",
    hiddenByPoster: true,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
  },
];

export function loadPreviewComments(): CommentRecord[] {
  if (typeof window === "undefined") return SEED_PREVIEW_COMMENTS;
  try {
    const raw = window.localStorage.getItem(PREVIEW_COMMENTS_KEY);
    if (!raw) return SEED_PREVIEW_COMMENTS;
    const parsed = JSON.parse(raw) as CommentRecord[];
    return Array.isArray(parsed) ? parsed : SEED_PREVIEW_COMMENTS;
  } catch {
    return SEED_PREVIEW_COMMENTS;
  }
}

export function savePreviewComments(comments: CommentRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREVIEW_COMMENTS_KEY, JSON.stringify(comments));
  } catch {
    // Ignore storage errors in preview mode.
  }
}
