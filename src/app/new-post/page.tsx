import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchMyHomeCampusId,
} from "@/modules/profiles/profiles-service";
import { PostComposer } from "@/modules/feed/components/PostComposer";

export const metadata: Metadata = { title: "New post" };

async function NewPostContent() {
  const [homeCampusId, faculties, departments] = await Promise.all([
    fetchMyHomeCampusId(),
    fetchActiveFaculties(),
    fetchActiveDepartments(),
  ]);

  return (
    <PostComposer
      initialHomeCampusId={homeCampusId}
      initialFaculties={faculties}
      initialDepartments={departments}
    />
  );
}

export default function NewPostPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading composer..." />}>
        <NewPostContent />
      </Suspense>
    </AppShell>
  );
}
