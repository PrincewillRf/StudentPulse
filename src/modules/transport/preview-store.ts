import type { FareComplaintRecord, TransportVoteRecord } from "./types";

/**
 * Browser-only sample transport data used ONLY when .env.local is absent.
 * Seeds realistic votes (including a previous-week baseline so ▲ +₦50 renders)
 * for Permsite–Ishieke and <5 votes on another route to test "not enough votes yet".
 */

const PREVIEW_VOTES_KEY = "studentpulse_preview_transport_votes_v1";
const PREVIEW_COMPLAINTS_KEY = "studentpulse_preview_transport_complaints_v1";

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export function getSeedPreviewVotes(): TransportVoteRecord[] {
  return [
    // Permsite-Ishieke: current week mode ₦500 (up +₦50 from last week's ₦450) + 1 outlier ₦9000 ignored
    { id: "tv-1", routeId: "permsite-ishieke", amountNaira: 500, voteDate: "2026-12-26", createdAt: daysAgo(1) },
    { id: "tv-2", routeId: "permsite-ishieke", amountNaira: 500, voteDate: "2026-12-25", createdAt: daysAgo(2) },
    { id: "tv-3", routeId: "permsite-ishieke", amountNaira: 500, voteDate: "2026-12-24", createdAt: daysAgo(3) },
    { id: "tv-4", routeId: "permsite-ishieke", amountNaira: 450, voteDate: "2026-12-23", createdAt: daysAgo(4) },
    { id: "tv-5", routeId: "permsite-ishieke", amountNaira: 500, voteDate: "2026-12-22", createdAt: daysAgo(5) },
    { id: "tv-6", routeId: "permsite-ishieke", amountNaira: 9000, voteDate: "2026-12-22", createdAt: daysAgo(5) },
    // Previous week (7..14d ago): ₦450
    { id: "tv-p1", routeId: "permsite-ishieke", amountNaira: 450, voteDate: "2026-12-18", createdAt: daysAgo(9) },
    { id: "tv-p2", routeId: "permsite-ishieke", amountNaira: 450, voteDate: "2026-12-17", createdAt: daysAgo(10) },
    { id: "tv-p3", routeId: "permsite-ishieke", amountNaira: 450, voteDate: "2026-12-16", createdAt: daysAgo(11) },
    { id: "tv-p4", routeId: "permsite-ishieke", amountNaira: 400, voteDate: "2026-12-15", createdAt: daysAgo(12) },
    { id: "tv-p5", routeId: "permsite-ishieke", amountNaira: 450, voteDate: "2026-12-14", createdAt: daysAgo(13) },
    // Permsite-Presco: 5 votes at ₦350 (down -₦50? no change baseline not set)
    { id: "tv-7", routeId: "permsite-presco", amountNaira: 350, voteDate: "2026-12-25", createdAt: daysAgo(1) },
    { id: "tv-8", routeId: "permsite-presco", amountNaira: 350, voteDate: "2026-12-24", createdAt: daysAgo(2) },
    { id: "tv-9", routeId: "permsite-presco", amountNaira: 350, voteDate: "2026-12-23", createdAt: daysAgo(3) },
    { id: "tv-10", routeId: "permsite-presco", amountNaira: 400, voteDate: "2026-12-22", createdAt: daysAgo(4) },
    { id: "tv-11", routeId: "permsite-presco", amountNaira: 300, voteDate: "2026-12-21", createdAt: daysAgo(5) },
  ];
}

export function getSeedPreviewComplaints(): FareComplaintRecord[] {
  return [
    {
      id: "tc-1",
      routeId: "permsite-ishieke",
      routeLabel: "Permsite–Ishieke",
      authorName: "Chidi E.",
      amountCharged: 700,
      note: "Driver charged ₦700 during evening rush hour instead of the usual ₦500.",
      createdAt: daysAgo(1),
    },
  ];
}

export function loadPreviewVotes(): TransportVoteRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PREVIEW_VOTES_KEY);
    if (!raw) return getSeedPreviewVotes();
    const parsed = JSON.parse(raw) as TransportVoteRecord[];
    return Array.isArray(parsed) ? parsed : getSeedPreviewVotes();
  } catch {
    return getSeedPreviewVotes();
  }
}

export function savePreviewVotes(votes: TransportVoteRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREVIEW_VOTES_KEY, JSON.stringify(votes));
  } catch {
    // Ignore storage errors in preview mode.
  }
}

export function loadPreviewComplaints(): FareComplaintRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PREVIEW_COMPLAINTS_KEY);
    if (!raw) return getSeedPreviewComplaints();
    const parsed = JSON.parse(raw) as FareComplaintRecord[];
    return Array.isArray(parsed) ? parsed : getSeedPreviewComplaints();
  } catch {
    return getSeedPreviewComplaints();
  }
}

export function savePreviewComplaints(list: FareComplaintRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREVIEW_COMPLAINTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors in preview mode.
  }
}
