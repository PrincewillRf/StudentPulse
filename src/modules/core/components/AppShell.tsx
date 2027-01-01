import { Suspense } from "react";
import { HeaderNotificationsSlot } from "@/modules/follow/components/HeaderNotificationsSlot";
import { HeaderYarnSlot } from "@/modules/messages/components/HeaderYarnSlot";
import { BrandHeader } from "./BrandHeader";
import { BottomNav, DesktopSideNav, TabletTopNav } from "./BottomNav";
import { OfflineBanner } from "./StateViews";

/**
 * Responsive app shell:
 * - Mobile (< 768px): compact ~56px top header + fixed 5-tab bottom bar.
 * - Tablet (768px–1023px): horizontal top nav + centred content column.
 * - Desktop (1024px+): sticky left sidebar + spacious main column.
 */
export function AppShell({
  children,
  headerRight,
}: {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
}) {
  const notificationsSlot = (
    <Suspense fallback={null}>
      <HeaderNotificationsSlot />
    </Suspense>
  );

  const yarnSlot = (
    <Suspense fallback={null}>
      <HeaderYarnSlot />
    </Suspense>
  );

  const headerActions = (
    <div className="flex items-center gap-0.5">
      {notificationsSlot}
      {yarnSlot}
    </div>
  );

  const combinedRight = (
    <div className="flex items-center gap-1">
      {headerActions}
      {headerRight}
    </div>
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1200px] bg-[var(--bg)] lg:border-x lg:border-[var(--line)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-[8px] focus:bg-[var(--brand-primary)] focus:px-4 focus:text-[14px] focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <DesktopSideNav headerSlot={<BrandHeader rightSlot={headerActions} />} />

      <div className="flex min-w-0 flex-1 flex-col pb-[72px] md:pb-10">
        {/* Mobile header (< 768px) */}
        <div className="sticky top-0 z-20 md:hidden">
          <BrandHeader rightSlot={combinedRight} />
        </div>

        {/* Tablet top header + horizontal nav (768px–1023px) */}
        <TabletTopNav
          brandSlot={<BrandHeader compact />}
          rightSlot={combinedRight}
        />

        {/* Optional desktop right action bar (1024px+) */}
        {headerRight ? (
          <div className="hidden lg:flex lg:min-h-[64px] lg:items-center lg:justify-end lg:border-b lg:border-[var(--line)] lg:px-6">
            {headerRight}
          </div>
        ) : null}

        <OfflineBanner />
        <main
          id="main-content"
          tabIndex={-1}
          className="w-full flex-1 md:mx-auto md:max-w-[720px] lg:mx-0 lg:max-w-none focus:outline-none"
        >
          {children}
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
