"use client";

import Link from "next/link";
import { ErrorState } from "@/modules/core/components/StateViews";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center bg-[var(--bg)] py-8">
      <ErrorState
        title="Could not load this page"
        message="Your network may be slow or briefly offline. Check your connection and try again."
        onRetry={reset}
      />
      <div className="px-4 md:px-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[var(--brand-primary)] underline"
        >
          Back to Feed
        </Link>
      </div>
    </main>
  );
}
