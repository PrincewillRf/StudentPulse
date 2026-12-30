"use client";

import { useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { toggleFollowAction } from "../follow-actions";
import type { FollowTargetType } from "../types";

/**
 * Reusable optimistic Follow / Following button for departments, levels,
 * campuses, places, and posts (never individual students).
 */
export function FollowButton({
  targetType,
  targetId,
  label,
  initialFollowing = false,
  compact = false,
}: {
  targetType: FollowTargetType;
  targetId: string;
  label: string;
  initialFollowing?: boolean;
  compact?: boolean;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [isFollowing, setIsFollowing] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);

  const handleToggle = async () => {
    if (!isPreview && !user) {
      openLoginPrompt(`follow this ${targetType}`);
      return;
    }

    const prev = isFollowing;
    setIsFollowing(!prev);
    if (isPreview) return;

    setBusy(true);
    const res = await toggleFollowAction({ targetType, targetId, label });
    setBusy(false);

    if (!res.ok) {
      // Roll back optimistic state if the server refuses.
      setIsFollowing(prev);
      return;
    }
    setIsFollowing(res.isFollowing);
  };

  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={isFollowing}
      onClick={handleToggle}
      className={`inline-flex cursor-pointer items-center justify-center rounded-[8px] border font-medium transition-colors disabled:opacity-60 ${
        compact ? "min-h-[44px] px-3 text-[12px]" : "min-h-[44px] px-4 text-[14px]"
      } ${
        isFollowing
          ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          : "border-[var(--line-strong)] text-[var(--text)] hover:bg-[var(--surface-info)]"
      }`}
    >
      {isFollowing ? "Following" : "Follow"}
    </button>
  );
}
