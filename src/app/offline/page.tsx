import type { Metadata } from "next";
import Link from "next/link";
import { BrandHeader } from "@/modules/core/components/BrandHeader";
import { OfflineRetryButton } from "./OfflineRetryButton";

export const metadata: Metadata = { title: "Offline" };

/**
 * Static offline fallback served by the service worker (/sw.js) when a
 * navigation fails without a network connection. Contains no user data and
 * performs no fetching, so it is safe to precache on shared devices.
 */
export default function OfflinePage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center space-y-4 px-4 py-10 text-center">
        <h1 className="text-[20px] font-semibold text-[var(--text)]">
          You are offline
        </h1>
        <p className="text-[15px] text-[var(--text-soft)]">
          StudentPulse needs a connection to load fresh campus updates, fares
          and messages. Your saved app shell stays available — reconnect to 3G/4G
          or Wi-Fi and try again.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <OfflineRetryButton />
          <Link
            href="/about"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-5 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
          >
            About StudentPulse
          </Link>
        </div>
      </main>
    </div>
  );
}
