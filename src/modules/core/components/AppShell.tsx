import { BrandHeader } from "./BrandHeader";
import { BottomNav, DesktopSideNav } from "./BottomNav";
import { OfflineBanner } from "./StateViews";

/**
 * Responsive app shell:
 * - Mobile (< 768px): compact top header + fixed 5-tab bottom navigation bar.
 * - Tablet / Desktop (md+): centered wide frame with sticky left sidebar
 *   navigation and a comfortable main content column.
 */
export function AppShell({
  children,
  headerRight,
}: {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl bg-[var(--bg)] md:border-x md:border-[var(--line)]">
      <DesktopSideNav headerSlot={<BrandHeader />} />

      <div className="flex min-w-0 flex-1 flex-col pb-[72px] md:pb-8">
        <div className="md:hidden">
          <BrandHeader rightSlot={headerRight} />
        </div>
        {headerRight ? (
          <div className="hidden md:flex md:min-h-[60px] md:items-center md:justify-end md:border-b md:border-[var(--line)] md:px-6">
            {headerRight}
          </div>
        ) : null}
        <OfflineBanner />
        <main className="flex-1">{children}</main>
      </div>

      <BottomNav />
    </div>
  );
}
