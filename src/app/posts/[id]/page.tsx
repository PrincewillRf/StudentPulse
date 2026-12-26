import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchFeedPostById } from "@/modules/feed/feed-service";
import { PostDetailView } from "@/modules/feed/components/PostDetailView";

export const metadata: Metadata = { title: "Post" };

async function PostDetailContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await fetchFeedPostById(id);
  return <PostDetailView postId={id} serverPost={post} />;
}

export default function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading post..." />}>
        <PostDetailContent params={params} />
      </Suspense>
    </AppShell>
  );
}
