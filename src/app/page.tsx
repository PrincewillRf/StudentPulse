import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchMyHomeCampusId,
} from "@/modules/profiles/profiles-service";
import { fetchFeedPostsPage } from "@/modules/feed/feed-service";
import { FeedScreen } from "@/modules/feed/components/FeedScreen";
import { fetchMyFollowLookupSets } from "@/modules/follow/follow-service";
import type { FollowLookupSets } from "@/modules/follow/types";

async function FeedContent() {
  const [feedPage, homeCampusId, faculties, departments, followSets] =
    await Promise.all([
      fetchFeedPostsPage({ limit: 20 }),
      fetchMyHomeCampusId(),
      fetchActiveFaculties(),
      fetchActiveDepartments(),
      fetchMyFollowLookupSets(),
    ]);

  return (
    <FeedScreen
      serverPosts={feedPage.posts}
      initialNextCursor={feedPage.nextCursor}
      initialHasMore={feedPage.hasMore}
      serverHomeCampusId={homeCampusId}
      faculties={faculties}
      departments={departments}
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
