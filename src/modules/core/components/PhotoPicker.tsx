"use client";

import { useEffect, useRef, useState } from "react";
import { formatFileSize, validateSelectedImageFile } from "../media-utils";

export interface SelectedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
}

/**
 * Reusable mobile-friendly photo picker (Android/iOS gallery & camera).
 * Compresses images before upload inside media-client.ts; strictly revokes
 * preview object URLs on removal/unmount to protect low-RAM phones.
 */
export function PhotoPicker({
  label,
  hint,
  maxPhotos,
  items,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  maxPhotos: number;
  items: SelectedPhotoItem[];
  onChange: (next: SelectedPhotoItem[]) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<SelectedPhotoItem[]>(items);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const handleFiles = (fileList: FileList | null) => {
    setError(null);
    if (!fileList || fileList.length === 0) return;

    const remaining = maxPhotos - items.length;
    if (remaining <= 0) {
      setError(`Maximum of ${maxPhotos} photos.`);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    const nextItems: SelectedPhotoItem[] = [];
    let skippedMessage: string | null = null;

    for (const file of Array.from(fileList)) {
      if (nextItems.length >= remaining) {
        skippedMessage = `Only the first ${maxPhotos} photos were added.`;
        break;
      }
      const check = validateSelectedImageFile(file);
      if (!check.ok) {
        skippedMessage = check.message;
        continue;
      }
      nextItems.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (skippedMessage) {
      setError(skippedMessage);
    }
    if (nextItems.length > 0) {
      onChange([...items, ...nextItems]);
    }
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const handleRemove = (id: string) => {
    const target = items.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }
    setError(null);
    onChange(items.filter((item) => item.id !== id));
  };

  const canAddMore = items.length < maxPhotos && !disabled;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-medium text-[var(--text)]">{label}</span>
        <span className="text-[12px] tabular-nums text-[var(--text-soft)]">
          {items.length}/{maxPhotos}
        </span>
      </div>

      {hint ? (
        <p className="text-[12px] text-[var(--text-soft)]">{hint}</p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={maxPhotos > 1}
        disabled={!canAddMore}
        onChange={(e) => handleFiles(e.target.files)}
        className="sr-only"
        aria-label={label}
      />

      {items.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="relative overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--surface-muted)]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.previewUrl}
                alt={item.file.name || "Selected photo"}
                className="aspect-square w-full object-cover"
              />
              <span className="block truncate bg-[var(--bg)] px-1.5 py-1 text-[11px] tabular-nums text-[var(--text-soft)]">
                {formatFileSize(item.file.size)}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleRemove(item.id)}
                aria-label={`Remove ${item.file.name || "photo"}`}
                className="absolute right-0 top-0 inline-flex h-[44px] w-[44px] cursor-pointer items-start justify-end p-1 disabled:opacity-50"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg)] text-[14px] font-semibold text-[var(--text)] hover:bg-[var(--surface-info)]">
                  ×
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {canAddMore ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--line)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          <span>{items.length > 0 ? "Add another photo" : "Add photo"}</span>
        </button>
      ) : null}

      {error ? (
        <p role="alert" className="text-[12px] font-medium text-[var(--status-urgent)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
