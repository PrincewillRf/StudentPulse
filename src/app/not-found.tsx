import Link from "next/link";

/**
 * Designed 404 screen matching the StudentPulse design system.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-8">
      <h1 className="text-[18px] font-semibold text-[var(--text)]">
        Page not found
      </h1>
      <p className="mt-2 text-[15px] text-[var(--text-soft)]">
        That page does not exist or may have moved.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] w-fit items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
      >
        Back to home
      </Link>
    </main>
  );
}
