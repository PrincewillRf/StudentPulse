"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows a high-contrast banner whenever the device drops offline,
 * and briefly confirms recovery when connection returns.
 */
export function OfflineBanner() {
  const [status, setStatus] = useState<"online" | "offline" | "reconnected">("online");
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    const syncStatus = () => {
      if (!navigator.onLine) {
        wasOfflineRef.current = true;
        setStatus("offline");
      } else if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setStatus("reconnected");
      } else {
        setStatus("online");
      }
    };
    syncStatus();
    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);
    return () => {
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
    };
  }, []);

  useEffect(() => {
    if (status !== "reconnected") return;
    const timer = window.setTimeout(() => setStatus("online"), 3500);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (status === "online") return null;

  if (status === "reconnected") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] px-4 py-2 text-[13px] font-medium text-[var(--brand-accent-text)]"
      >
        Back online. Pull or reload to fetch the latest campus updates.
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-pending)]/40 bg-[var(--surface-pending)] px-4 py-2.5 text-[13px] text-[var(--status-pending)]"
    >
      <p>
        <span className="font-semibold">No network.</span> Fresh updates need a
        connection — posts, votes and messages send once 3G/4G returns.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-[8px] border border-[var(--status-pending)] bg-[var(--bg)] px-3 text-[13px] font-medium text-[var(--status-pending)] hover:bg-[var(--surface-pending-soft)]"
      >
        Retry
      </button>
    </div>
  );
}

/**
 * Default lightweight list skeleton replacing generic spinners.
 */
export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full space-y-4 px-4 py-5 sm:px-5"
    >
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="space-y-2.5 border-b border-[var(--line)] pb-4 last:border-b-0"
          aria-hidden="true"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="sp-skeleton h-3.5 w-28" />
            <div className="sp-skeleton h-3.5 w-12" />
          </div>
          <div className="sp-skeleton h-4 w-full" />
          <div className="sp-skeleton h-4 w-3/4" />
        </div>
      ))}
    </div>
  );
}

/**
 * Layout-matched skeleton for the Feed screen (filter strip + editorial cards).
 */
export function FeedSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-[680px]"
    >
      <span className="sr-only">Loading campus feed...</span>
      <div
        className="flex min-h-[48px] items-center gap-3 border-b border-[var(--line)] px-4 sm:min-h-[63px]"
        aria-hidden="true"
      >
        <div className="sp-skeleton h-4 w-10" />
        <div className="sp-skeleton h-4 w-16" />
        <div className="sp-skeleton h-4 w-14" />
        <div className="sp-skeleton h-4 w-14" />
        <div className="sp-skeleton ml-auto h-9 w-20 rounded-[8px]" />
      </div>
      <div className="divide-y divide-[var(--line)] border-b border-[var(--line)]" aria-hidden="true">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-3 px-4 py-4 sm:px-5 sm:py-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="sp-skeleton h-3.5 w-14" />
                <div className="sp-skeleton h-3.5 w-20" />
              </div>
              <div className="sp-skeleton h-3.5 w-10" />
            </div>
            <div className="space-y-2">
              <div className="sp-skeleton h-4 w-full" />
              <div className="sp-skeleton h-4 w-11/12" />
              {idx === 0 ? <div className="sp-skeleton h-4 w-2/3" /> : null}
            </div>
            {idx === 0 ? (
              <div className="grid grid-cols-2 gap-2 pt-1 sm:flex">
                <div className="sp-skeleton h-11 w-full rounded-[8px] sm:w-28" />
                <div className="sp-skeleton h-11 w-full rounded-[8px] sm:w-28" />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Layout-matched skeleton for the 6-route Transport fare board.
 */
export function TransportSkeleton() {
  return (
    <div role="status" aria-live="polite" className="w-full">
      <span className="sr-only">Loading inter-campus fares...</span>
      <div className="space-y-2 border-b border-[var(--line)] px-4 py-3.5 md:px-6" aria-hidden="true">
        <div className="sp-skeleton h-5 w-40" />
        <div className="sp-skeleton h-3.5 w-64 max-w-full" />
      </div>
      <div
        className="grid grid-cols-1 divide-y divide-[var(--line)] md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-6"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex min-h-[76px] items-center justify-between gap-3 px-4 py-3.5 md:rounded-[10px] md:border md:border-[var(--line)]"
          >
            <div className="space-y-2">
              <div className="sp-skeleton h-4 w-36" />
              <div className="sp-skeleton h-3 w-28" />
            </div>
            <div className="space-y-1.5 text-right">
              <div className="sp-skeleton ml-auto h-5 w-16" />
              <div className="sp-skeleton ml-auto h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Layout-matched skeleton for the Places directory.
 */
export function PlacesSkeleton() {
  return (
    <div role="status" aria-live="polite" className="w-full">
      <span className="sr-only">Loading campus places...</span>
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3.5 md:px-6" aria-hidden="true">
        <div className="space-y-1.5">
          <div className="sp-skeleton h-5 w-24" />
          <div className="sp-skeleton h-3.5 w-52 max-w-full" />
        </div>
        <div className="sp-skeleton h-11 w-28 rounded-[8px]" />
      </div>
      <div className="space-y-3 border-b border-[var(--line)] px-4 py-3 md:px-6" aria-hidden="true">
        <div className="sp-skeleton h-11 w-full rounded-[8px]" />
        <div className="flex gap-2 overflow-hidden">
          <div className="sp-skeleton h-11 w-24 shrink-0 rounded-[8px]" />
          <div className="sp-skeleton h-11 w-20 shrink-0 rounded-[8px]" />
          <div className="sp-skeleton h-11 w-20 shrink-0 rounded-[8px]" />
          <div className="sp-skeleton h-11 w-20 shrink-0 rounded-[8px]" />
        </div>
      </div>
      <div
        className="grid grid-cols-1 divide-y divide-[var(--line)] md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-6"
        aria-hidden="true"
      >
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="space-y-2.5 px-4 py-4 md:rounded-[10px] md:border md:border-[var(--line)]"
          >
            <div className="sp-skeleton h-4 w-44" />
            <div className="sp-skeleton h-3 w-36" />
            <div className="flex justify-between pt-1">
              <div className="sp-skeleton h-3.5 w-24" />
              <div className="sp-skeleton h-3.5 w-28" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Layout-matched skeleton for the Complaints list.
 */
export function ComplaintsSkeleton() {
  return (
    <div role="status" aria-live="polite" className="w-full">
      <span className="sr-only">Loading complaints...</span>
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3.5 md:px-6" aria-hidden="true">
        <div className="space-y-1.5">
          <div className="sp-skeleton h-5 w-28" />
          <div className="sp-skeleton h-3.5 w-52 max-w-full" />
        </div>
        <div className="sp-skeleton h-11 w-32 rounded-[8px]" />
      </div>
      <div className="space-y-3 px-4 py-4 md:px-6" aria-hidden="true">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex items-start justify-between gap-3 rounded-[10px] border border-[var(--line)] p-4"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <div className="sp-skeleton h-3 w-40 max-w-full" />
              <div className="sp-skeleton h-4 w-full" />
              <div className="sp-skeleton h-4 w-2/3" />
            </div>
            <div className="sp-skeleton h-14 w-14 shrink-0 rounded-[8px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mx-4 my-6 rounded-[10px] border border-[var(--line)] bg-[var(--surface-muted)] px-5 py-8 text-center md:mx-6">
      <h2 className="text-[16px] font-semibold text-[var(--text)]">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-[15px] text-[var(--text-soft)]">
        {description}
      </p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Could not load this screen",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="mx-4 my-6 rounded-[10px] border border-[var(--status-urgent)]/40 bg-[var(--surface-urgent)] p-4 md:mx-6"
    >
      <h2 className="text-[16px] font-semibold text-[var(--status-urgent)]">
        {title}
      </h2>
      <p className="mt-1.5 text-[15px] text-[var(--text)]">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--status-urgent)] bg-[var(--bg)] px-4 text-[14px] font-semibold text-[var(--status-urgent)] hover:bg-[var(--surface-notice)]"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
