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

async function FeedContent() {
  const [posts, homeCampusId, faculties, departments] = await Promise.all([
    fetchFeedPosts(50),
    fetchMyHomeCampusId(),
    fetchActiveFaculties(),
    fetchActiveDepartments(),
  ]);

  return (
    <FeedScreen
      serverPosts={posts}
      serverHomeCampusId={homeCampusId}
      faculties={faculties}
      departments={departments}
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
