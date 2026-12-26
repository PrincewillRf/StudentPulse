import { AppShell } from "@/modules/core/components/AppShell";
import { CampusFeedPlaceholder } from "@/modules/core/components/CampusFeedPlaceholder";

/**
 * Feed home screen. Always opens on "All" campus tab.
 */
export default function FeedPage() {
  return (
    <AppShell>
      <CampusFeedPlaceholder />
    </AppShell>
  );
}
