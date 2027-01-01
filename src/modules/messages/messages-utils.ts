import { YARN_MAX_MESSAGE_LENGTH, type YarnMessageRecord } from "./types";

/**
 * Pure validation, formatting and live-update helpers for Yarn
 * (24-hour disappearing 1-on-1 DMs).
 */

export function validateYarnMessageBody(
  raw: string
): { ok: true; body: string } | { ok: false; message: string } {
  const clean = raw.trim();
  if (clean.length < 1) {
    return { ok: false, message: "Type a message before sending." };
  }
  if (clean.length > YARN_MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      message: `Keep Yarn messages under ${YARN_MAX_MESSAGE_LENGTH} characters.`,
    };
  }
  return { ok: true, body: clean };
}

export function formatYarnExpiryCountdown(
  expiresAtIso: string | null,
  nowMs: number
): string {
  if (!expiresAtIso) return "Clears in 24h";
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return "Clears in 24h";
  const diffMin = Math.ceil((expMs - nowMs) / 60000);
  if (diffMin <= 0) return "Expiring";
  if (diffMin < 60) return `Wipes in ${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `Wipes in ${hrs}h ${mins}m` : `Wipes in ${hrs}h`;
}

export function isYarnExpired(expiresAtIso: string, nowMs: number): boolean {
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return true;
  return expMs <= nowMs;
}

/**
 * Merges a freshly polled page of messages into the current list:
 * de-duplicates by messageId (poll overlap / own just-sent message), lets the
 * incoming copy win on conflict, and returns a stable createdAt-ascending list.
 */
export function mergeYarnMessages(
  current: YarnMessageRecord[],
  incoming: YarnMessageRecord[]
): YarnMessageRecord[] {
  if (incoming.length === 0) return current;
  const byId = new Map<string, YarnMessageRecord>();
  for (const m of current) byId.set(m.messageId, m);
  for (const m of incoming) byId.set(m.messageId, m);
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
}

/**
 * True when a polled page contains at least one message the current list
 * did not already have. Used to avoid redundant read-marker writes.
 */
export function hasNewYarnMessages(
  current: YarnMessageRecord[],
  incoming: YarnMessageRecord[]
): boolean {
  if (incoming.length === 0) return false;
  const known = new Set(current.map((m) => m.messageId));
  return incoming.some((m) => !known.has(m.messageId));
}

/**
 * Client-side unread count for a thread from its loaded messages.
 * The authoritative badge comes from messages_thread_unread_counts(); this
 * helper is used for optimistic UI and unit tests. Own messages never count.
 */
export function computeYarnUnreadCount(
  messages: Pick<YarnMessageRecord, "senderId" | "createdAt">[],
  lastReadAtIso: string | null,
  currentUserId: string | null
): number {
  if (!currentUserId) return 0;
  const readMs = lastReadAtIso ? Date.parse(lastReadAtIso) : 0;
  const safeReadMs = Number.isFinite(readMs) ? readMs : 0;
  return messages.filter((m) => {
    if (m.senderId === currentUserId) return false;
    const createdMs = Date.parse(m.createdAt);
    return Number.isFinite(createdMs) && createdMs > safeReadMs;
  }).length;
}

/** Sums a threadId -> count map into a header badge total (9+ capped by UI). */
export function sumYarnUnread(counts: Record<string, number> | null | undefined): number {
  if (!counts) return 0;
  return Object.values(counts).reduce((total, n) => total + (Number.isFinite(n) ? n : 0), 0);
}
