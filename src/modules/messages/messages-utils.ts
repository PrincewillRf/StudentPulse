import { YARN_MAX_MESSAGE_LENGTH } from "./types";

/**
 * Pure validation & formatting helpers for Yarn (24-hour disappearing 1-on-1 DMs).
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
