import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchMyHomeCampusId,
} from "@/modules/profiles/profiles-service";
import { fetchFeedPosts } from "@/modules/feed/feed-service";
import { FeedScreen } from "@/modules/feed/components/FeedScreen";
import { fetchMyFollowLookupSets } from "@/modules/follow/follow-service";
import type { FollowLookupSets } from "@/modules/follow/types";
import { fetchFareRangeSummary } from "@/modules/transport/transport-service";

async function FeedContent() {
  const [posts, homeCampusId, faculties, departments, fareRangeLabel, followSets] =
    await Promise.all([
      fetchFeedPosts(50),
      fetchMyHomeCampusId(),
      fetchActiveFaculties(),
      fetchActiveDepartments(),
      fetchFareRangeSummary(),
      fetchMyFollowLookupSets(),
    ]);

  return (
    <FeedScreen
      serverPosts={posts}
      serverHomeCampusId={homeCampusId}
      faculties={faculties}
      departments={departments}
      fareRangeLabel={fareRangeLabel}
      followSets={followSets as FollowLookupSets}
    />
  );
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
