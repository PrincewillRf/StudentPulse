import { LoadingState } from "@/modules/core/components/StateViews";

export default function Loading() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl items-center justify-center bg-[var(--bg)]">
      <LoadingState label="Loading StudentPulse..." />
    </main>
  );
}
