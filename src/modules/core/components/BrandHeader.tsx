import Link from "next/link";
import { APP_IDENTITY } from "../config";

/**
 * Custom geometric "SP" Masthead mark (Logo B):
 * - Rounded architectural tile (no shield, no university crest).
 * - Bespoke vector S ribbon with parallel angled masthead cuts (not a font glyph).
 * - Sea-green pulse dot aligned to the baseline.
 * Scales cleanly from 16px to 512px and reads clearly in monochrome.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      data-mark="sp-masthead"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="var(--brand-primary, #262c6b)" />
      <path
        d="M19.1 7.2H12.2C8.7 7.2 6.7 9.2 6.7 12.2C6.7 14.9 8.2 16.6 11 17L13.7 17.4C15.3 17.6 16.1 18.2 16.1 19.2C16.1 20.3 15.2 21 13.6 21H7.8L6.9 24.4H14C17.6 24.4 19.6 22.3 19.6 19.4C19.6 16.6 18 14.8 15 14.4L12.3 14C10.8 13.8 10.1 13.2 10.1 12.2C10.1 11.2 10.8 10.6 12.2 10.6H18.2L19.1 7.2Z"
        fill="#FFFFFF"
      />
      <circle cx="23.4" cy="22" r="2.4" fill="#5FB197" />
    </svg>
  );
}

/**
 * Shared top header with custom SP masthead mark and serif StudentPulse wordmark.
 * Compact ~56px on phones, scaled comfortably on larger screens.
 * Motto lives on /about and /signup rather than the persistent header.
 */
export function BrandHeader({
  rightSlot,
  compact = false,
}: {
  rightSlot?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <header
      className={`flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg)] px-4 ${
        compact
          ? "min-h-[56px] border-b-0 px-0 py-1.5"
          : "min-h-[56px] py-1.5 md:min-h-[64px] md:px-5"
      }`}
    >
      <Link
        href="/"
        className="flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-[8px] pr-2 transition-opacity hover:opacity-85"
        aria-label={`${APP_IDENTITY.name} home`}
      >
        <BrandMark size={28} />
        <span className="truncate font-[family-name:var(--font-wordmark-serif)] text-[18px] font-bold leading-none tracking-[-0.015em] text-[var(--text)] md:text-[19px]">
          {APP_IDENTITY.name}
        </span>
      </Link>
      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </header>
  );
}
