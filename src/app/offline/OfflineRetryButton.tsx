"use client";

/**
 * Full-document retry for the offline fallback. A plain Link would do a client
 * navigation (RSC fetch), which cannot succeed while offline; assigning the
 * location forces a fresh document load through the service worker.
 */
export function OfflineRetryButton() {
  return (
    <button
      type="button"
      // Full document reload (not client routing) so the retry goes through the
      // service worker/network again from the offline fallback page.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      onClick={() => window.location.assign("/")}
      className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-5 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
    >
      Try again
    </button>
  );
}
