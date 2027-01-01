/**
 * Pure image upload validation & path helpers (safe for server, client, and Vitest).
 * Mirrors supabase/migrations/0023_photo_uploads.sql.
 */

export const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB camera pick limit before compression
export const MAX_UPLOAD_IMAGE_BYTES = 1_572_864; // 1.5 MB hard bucket limit after compression
export const MAX_FEED_PHOTOS = 3;
export const MAX_PLACE_PHOTOS = 5;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export type PhotoBucketName = "feed-photos" | "places-photos";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE_STORAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;

export function isAllowedImageType(mimeType: string): mimeType is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
    mimeType.trim().toLowerCase()
  );
}

export function getSafeImageExtension(mimeType: AllowedImageMimeType): "jpg" | "png" | "webp" {
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/png") return "png";
  return "jpg";
}

export function buildPhotoStoragePath(
  userId: string,
  fileUuid: string,
  mimeType: AllowedImageMimeType
): string | null {
  const cleanUser = userId.trim().toLowerCase();
  const cleanFile = fileUuid.trim().toLowerCase();
  if (!UUID_RE.test(cleanUser) || !UUID_RE.test(cleanFile)) return null;
  const ext = getSafeImageExtension(mimeType);
  return `${cleanUser}/${cleanFile}.${ext}`;
}

export function isValidPhotoStoragePath(
  path: string,
  expectedUserId?: string
): boolean {
  const trimmed = path.trim();
  if (!SAFE_STORAGE_PATH_RE.test(trimmed)) return false;
  if (expectedUserId) {
    const ownerPrefix = expectedUserId.trim().toLowerCase();
    return trimmed.split("/")[0] === ownerPrefix;
  }
  return true;
}

export function validateSelectedImageFile(file: {
  type: string;
  size: number;
  name?: string;
}): { ok: true } | { ok: false; message: string } {
  if (!isAllowedImageType(file.type)) {
    return {
      ok: false,
      message: "Choose a JPEG, PNG, or WebP photo.",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      message: "This image file appears to be empty.",
    };
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    return {
      ok: false,
      message: "Photo is larger than 10 MB. Pick a smaller image.",
    };
  }
  return { ok: true };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 KB";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
