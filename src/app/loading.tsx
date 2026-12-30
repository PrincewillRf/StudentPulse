import { FeedSkeleton } from "@/modules/core/components/StateViews";

export default function Loading() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-[680px] bg-[var(--bg)] pt-4">
      <FeedSkeleton />
    </main>
  );
}
