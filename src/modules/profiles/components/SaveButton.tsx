"use client";

import { useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { toggleSavedItemAction } from "../profiles-actions";
import type { SavedTargetType } from "../profiles-service";

/**
 * Reusable optimistic Save / Saved button for posts and places.
 * Uses profiles_saved (RLS strictly own-row only).
 */
export function SaveButton({
  targetType,
  targetId,
  initialSaved = false,
  compact = false,
}: {
  targetType: SavedTargetType;
  targetId: string;
  initialSaved?: boolean;
  compact?: boolean;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [isSaved, setIsSaved] = useState(initialSaved);
  const [busy, setBusy] = useState(false);

  const handleToggle = async () => {
    if (!isPreview && !user) {
      openLoginPrompt(`save this ${targetType}`);
      return;
    }

    const prev = isSaved;
    setIsSaved(!prev);
    if (isPreview) return;

    setBusy(true);
    const res = await toggleSavedItemAction({ targetType, targetId });
    setBusy(false);

    if (!res.ok) {
      setIsSaved(prev);
      return;
    }
    setIsSaved(res.isSaved);
  };

  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={isSaved}
      onClick={handleToggle}
      className={`inline-flex cursor-pointer items-center justify-center rounded-[8px] border font-medium transition-colors disabled:opacity-60 ${
        compact ? "min-h-[44px] px-3 text-[12px]" : "min-h-[44px] px-4 text-[14px]"
      } ${
        isSaved
          ? "border-[var(--brand-primary)] bg-[var(--surface-info)] text-[var(--brand-primary)]"
          : "border-[var(--line-strong)] text-[var(--text)] hover:bg-[var(--surface-info)]"
      }`}
    >
      {isSaved ? "Saved" : "Save"}
    </button>
  );
}
