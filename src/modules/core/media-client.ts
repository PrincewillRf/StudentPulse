"use client";

import { createSupabaseBrowserClient } from "./supabase-browser";
import {
  buildPhotoStoragePath,
  isAllowedImageType,
  MAX_UPLOAD_IMAGE_BYTES,
  validateSelectedImageFile,
  type AllowedImageMimeType,
  type PhotoBucketName,
} from "./media-utils";

/**
 * Browser-only image compression + Supabase Storage upload helpers.
 * Re-encoding through <canvas> shrinks 4-8 MB Android camera photos down to
 * ~80-250 KB (saves Nigerian mobile data) and strips EXIF/GPS metadata.
 */

export interface CompressedImageResult {
  blob: Blob;
  mimeType: AllowedImageMimeType;
  width: number;
  height: number;
}

function loadHtmlImage(srcUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = srcUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: AllowedImageMimeType,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function compressImageForUpload(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<CompressedImageResult> {
  const check = validateSelectedImageFile(file);
  if (!check.ok) {
    throw new Error(check.message);
  }

  const maxDimension = options?.maxDimension ?? 1280;
  const quality = options?.quality ?? 0.78;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await loadHtmlImage(objectUrl);
    const sourceW = img.naturalWidth || img.width;
    const sourceH = img.naturalHeight || img.height;
    if (!sourceW || !sourceH) {
      throw new Error("Could not read image dimensions.");
    }

    const scale = Math.min(1, maxDimension / Math.max(sourceW, sourceH));
    const targetW = Math.max(1, Math.round(sourceW * scale));
    const targetH = Math.max(1, Math.round(sourceH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not prepare image compressor.");
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP for smaller Nigerian mobile uploads, fall back to JPEG.
    let mimeType: AllowedImageMimeType = "image/webp";
    let blob = await canvasToBlob(canvas, mimeType, quality);
    if (!blob || blob.type !== "image/webp") {
      mimeType = "image/jpeg";
      blob = await canvasToBlob(canvas, mimeType, quality);
    }

    // One more gentle pass if still over the 1.5 MB bucket cap.
    if (blob && blob.size > MAX_UPLOAD_IMAGE_BYTES) {
      const tighterW = Math.max(1, Math.round(targetW * 0.72));
      const tighterH = Math.max(1, Math.round(targetH * 0.72));
      canvas.width = tighterW;
      canvas.height = tighterH;
      ctx.drawImage(img, 0, 0, tighterW, tighterH);
      mimeType = "image/jpeg";
      blob = await canvasToBlob(canvas, mimeType, 0.65);
      if (!blob || blob.size > MAX_UPLOAD_IMAGE_BYTES) {
        throw new Error("Photo is still over 1.5 MB after compression. Try a smaller photo.");
      }
      return { blob, mimeType, width: tighterW, height: tighterH };
    }

    if (!blob) {
      throw new Error("Could not compress this photo.");
    }
    if (!isAllowedImageType(mimeType)) {
      throw new Error("Unsupported output image format.");
    }
    return { blob, mimeType, width: targetW, height: targetH };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadImageToBucket(input: {
  bucket: PhotoBucketName;
  userId: string;
  file: File;
}): Promise<
  | { ok: true; path: string; publicUrl: string | null; sizeBytes: number }
  | { ok: false; message: string }
> {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) {
    return { ok: false, message: "Photo uploads are unavailable in preview mode." };
  }

  let compressed: CompressedImageResult;
  try {
    compressed = await compressImageForUpload(input.file);
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Could not process this photo.",
    };
  }

  const fileUuid = crypto.randomUUID();
  const storagePath = buildPhotoStoragePath(input.userId, fileUuid, compressed.mimeType);
  if (!storagePath) {
    return { ok: false, message: "Could not build a safe upload path." };
  }

  const { error } = await supabase.storage
    .from(input.bucket)
    .upload(storagePath, compressed.blob, {
      contentType: compressed.mimeType,
      cacheControl: "3600",
      upsert: false,
    });

  if (error) {
    return {
      ok: false,
      message:
        error.message?.toLowerCase().includes("bucket")
          ? "Photo storage is not set up on the database yet."
          : "Could not upload photo right now. Check your connection and try again.",
    };
  }

  const publicUrl =
    input.bucket === "places-photos"
      ? supabase.storage.from(input.bucket).getPublicUrl(storagePath).data.publicUrl
      : null;

  return {
    ok: true,
    path: storagePath,
    publicUrl,
    sizeBytes: compressed.blob.size,
  };
}

export async function removeImagesFromBucket(input: {
  bucket: PhotoBucketName;
  paths: string[];
}): Promise<void> {
  if (input.paths.length === 0) return;
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;
  try {
    await supabase.storage.from(input.bucket).remove(input.paths);
  } catch {
    // Best-effort cleanup only.
  }
}
