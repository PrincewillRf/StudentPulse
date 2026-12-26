import Link from "next/link";
import { APP_IDENTITY } from "../config";

/**
 * Shared top header with placeholder emblem, serif StudentPulse wordmark,
 * and motto underneath (StudentPulseDes.md Part 7).
 */
export function BrandHeader({ rightSlot }: { rightSlot?: React.ReactNode }) {
  return (
    <header className="flex min-h-[60px] items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg)] px-4 py-2">
      <Link
        href="/"
        className="flex min-h-[44px] items-center gap-2 rounded-[8px] pr-2"
        aria-label={`${APP_IDENTITY.name} home`}
      >
        {/* Placeholder emblem until permission is granted for the real EBSU crest. */}
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="36" height="36" rx="8" fill="#2A2F78" />
          <path
            d="M18 8L27 12V19C27 23.6 23.2 27.1 18 28.5C12.8 27.1 9 23.6 9 19V12L18 8Z"
            stroke="#5FB197"
            strokeWidth="2"
          />
          <circle cx="18" cy="18" r="3" fill="#FFFFFF" />
        </svg>
        <div className="leading-tight">
          <div className="font-[family-name:var(--font-wordmark-serif)] text-[18px] font-bold tracking-tight text-[var(--text)]">
            {APP_IDENTITY.name}
          </div>
          <div className="text-[12px] text-[var(--text-soft)]">
            {APP_IDENTITY.motto}
          </div>
        </div>
      </Link>
      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </header>
  );
}
