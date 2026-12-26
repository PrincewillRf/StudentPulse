"use client";

import { ErrorState } from "@/modules/core/components/StateViews";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center bg-[var(--bg)]">
      <ErrorState
        title="Something went wrong"
        message="We could not load this screen. Check your connection and try again."
        onRetry={reset}
      />
    </main>
  );
}
