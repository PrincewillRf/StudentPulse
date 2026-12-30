import Link from "next/link";
import { BrandHeader } from "@/modules/core/components/BrandHeader";

/**
 * Designed 404 screen matching the StudentPulse design system.
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col bg-[var(--bg)]">
      <BrandHeader />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10">
        <h1 className="text-[20px] font-semibold text-[var(--text)]">
          Page not found
        </h1>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          This link does not exist on StudentPulse or the post may have been
          removed.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            Back to Feed
          </Link>
          <Link
            href="/transport"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] border border-[var(--line-strong)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-muted)]"
          >
            Transport fares
          </Link>
        </div>
      </main>
    </div>
  );
}
