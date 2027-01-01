import { describe, expect, it } from "vitest";
import {
  buildPhotoStoragePath,
  formatFileSize,
  getSafeImageExtension,
  isAllowedImageType,
  isValidPhotoStoragePath,
  MAX_RAW_IMAGE_BYTES,
  validateSelectedImageFile,
} from "./media-utils";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const FILE_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("media-utils", () => {
  it("accepts only JPEG, PNG, and WebP MIME types (rejects SVG/HTML/PDF)", () => {
    expect(isAllowedImageType("image/jpeg")).toBe(true);
    expect(isAllowedImageType("image/png")).toBe(true);
    expect(isAllowedImageType("image/webp")).toBe(true);
    expect(isAllowedImageType("image/svg+xml")).toBe(false);
    expect(isAllowedImageType("text/html")).toBe(false);
    expect(isAllowedImageType("application/pdf")).toBe(false);
  });

  it("builds safe UUID-scoped storage paths and rejects traversal", () => {
    const path = buildPhotoStoragePath(USER_A, FILE_1, "image/webp");
    expect(path).toBe(`${USER_A}/${FILE_1}.webp`);
    expect(getSafeImageExtension("image/jpeg")).toBe("jpg");
    expect(isValidPhotoStoragePath(path!, USER_A)).toBe(true);
    expect(isValidPhotoStoragePath(path!, USER_B)).toBe(false);
    expect(isValidPhotoStoragePath(`../${FILE_1}.webp`, USER_A)).toBe(false);
    expect(isValidPhotoStoragePath(`${USER_A}/${FILE_1}.svg`, USER_A)).toBe(false);
    expect(buildPhotoStoragePath("not-a-uuid", FILE_1, "image/png")).toBeNull();
  });

  it("validates raw selected image file type and size limits", () => {
    expect(validateSelectedImageFile({ type: "image/jpeg", size: 250_000 }).ok).toBe(true);
    expect(validateSelectedImageFile({ type: "image/svg+xml", size: 1200 }).ok).toBe(false);
    expect(validateSelectedImageFile({ type: "image/png", size: 0 }).ok).toBe(false);
    expect(
      validateSelectedImageFile({ type: "image/jpeg", size: MAX_RAW_IMAGE_BYTES + 1 }).ok
    ).toBe(false);
  });

  it("formats human-readable file sizes", () => {
    expect(formatFileSize(500)).toBe("500 B");
    expect(formatFileSize(145_000)).toBe("142 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});
