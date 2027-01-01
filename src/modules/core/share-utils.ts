/**
 * Pure helpers for building safe, WhatsApp-friendly share links & excerpts.
 * Only accepts single-leading-slash relative paths so open-redirect or
 * javascript: URLs can never be shared.
 */

export function isSafeSharePath(path: string): boolean {
  const trimmed = path.trim();
  return /^\/(?!\/)/.test(trimmed) && !/[\r\n]/.test(trimmed);
}

export function buildShareUrl(origin: string, relativePath: string): string | null {
  if (!isSafeSharePath(relativePath)) return null;
  const cleanOrigin = origin.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(cleanOrigin)) return null;
  return `${cleanOrigin}${relativePath.trim()}`;
}

export function formatShareExcerpt(text: string, maxLength = 120): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (!singleLine) return "";
  if (singleLine.length <= maxLength) return singleLine;
  const slice = singleLine.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}
