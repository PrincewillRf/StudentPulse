import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchMyHomeCampusId } from "@/modules/profiles/profiles-service";
import { FeedWithHomeCampus } from "@/modules/profiles/components/FeedWithHomeCampus";

/**
 * Feed home screen. Always opens on "All" campus tab.
 */
async function FeedContent() {
  const homeCampusId = await fetchMyHomeCampusId();
  return <FeedWithHomeCampus serverHomeCampusId={homeCampusId} />;
}

export default function FeedPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading feed..." />}>
        <FeedContent />
      </Suspense>
    </AppShell>
  );
}
