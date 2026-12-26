import { BrandHeader } from "./BrandHeader";
import { BottomNav } from "./BottomNav";
import { OfflineBanner } from "./StateViews";

/**
 * Standard mobile-first app shell with header, offline indicator,
 * scrollable main area, and bottom navigation bar.
 */
export function AppShell({
  children,
  headerRight,
}: {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col bg-[var(--bg)] pb-[72px]">
      <BrandHeader rightSlot={headerRight} />
      <OfflineBanner />
      <main className="flex-1">{children}</main>
      <BottomNav />
    </div>
  );
}
