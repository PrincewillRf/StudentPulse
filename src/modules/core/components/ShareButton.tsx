"use client";

import { useEffect, useRef, useState } from "react";
import { buildShareUrl, formatShareExcerpt } from "../share-utils";

/**
 * Compact 44px+ Share / Copy link button usable on posts, places, and routes.
 * Uses the native Web Share API on supported phones (great for WhatsApp groups)
 * and falls back cleanly to clipboard copy with inline confirmation feedback.
 */
export function ShareButton({
  path,
  title,
  text,
  compact = false,
  className = "",
}: {
  path: string;
  title: string;
  text?: string;
  compact?: boolean;
  className?: string;
}) {
  const [feedback, setFeedback] = useState<"copied" | "error" | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const flash = (kind: "copied" | "error") => {
    setFeedback(kind);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setFeedback(null), 2400);
  };

  const handleShare = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const shareUrl = buildShareUrl(origin, path);
    if (!shareUrl) {
      flash("error");
      return;
    }

    const excerpt = text ? formatShareExcerpt(text, 120) : undefined;

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title,
          ...(excerpt ? { text: excerpt } : {}),
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        // Fall through to clipboard copy if share sheet is blocked/unavailable.
      }
    }

    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        flash("copied");
        return;
      } catch {
        // Fall through to error message.
      }
    }

    flash("error");
  };

  const label =
    feedback === "copied"
      ? "Link copied"
      : feedback === "error"
        ? "Copy from bar"
        : "Share";

  return (
    <button
      type="button"
      onClick={handleShare}
      aria-label={feedback === "copied" ? "Link copied to clipboard" : `Share ${title}`}
      title={feedback === "copied" ? "Link copied" : "Share or copy link"}
      className={`relative z-10 pointer-events-auto inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] transition-colors focus-visible:outline-offset-0 ${
        compact
          ? "px-2.5 text-[12px] font-medium"
          : "border border-[var(--line)] bg-[var(--bg)] px-3 text-[13px] font-medium"
      } ${
        feedback === "copied"
          ? "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          : feedback === "error"
            ? "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
            : "text-[var(--text-soft)] hover:bg-[var(--surface-info)] hover:text-[var(--text)]"
      } ${className}`}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        {feedback === "copied" ? (
          <polyline points="20 6 9 17 4 12" />
        ) : (
          <>
            <circle cx="18" cy="5" r="3" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="19" r="3" />
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
          </>
        )}
      </svg>
      <span>{label}</span>
    </button>
  );
}
