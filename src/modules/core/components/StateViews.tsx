"use client";

import { useEffect, useState } from "react";

/**
 * Shows a subtle banner whenever the phone or browser loses connection.
 */
export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncStatus = () => setIsOffline(!navigator.onLine);
    syncStatus();
    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);
    return () => {
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[var(--line)] bg-[var(--surface-info)] px-4 py-2 text-[12px] text-[var(--text)]"
    >
      <span className="font-semibold">Offline:</span> You are not connected to
      the internet. Cached screens remain readable, and actions will work when
      you reconnect.
    </div>
  );
}

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center"
    >
      <span
        className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--line)] border-t-[var(--brand-primary)]"
        aria-hidden="true"
      />
      <p className="text-[15px] text-[var(--text-soft)]">{label}</p>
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
    <div className="px-4 py-12 text-center">
      <h2 className="text-[16px] font-semibold text-[var(--text)]">{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-[15px] text-[var(--text-soft)]">
        {description}
      </p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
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
      className="mx-4 my-6 rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-4"
    >
      <h2 className="text-[16px] font-semibold text-[var(--status-urgent)]">
        {title}
      </h2>
      <p className="mt-2 text-[15px] text-[var(--text-soft)]">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
