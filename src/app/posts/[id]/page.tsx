import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchFeedPostById } from "@/modules/feed/feed-service";
import { PostDetailView } from "@/modules/feed/components/PostDetailView";
import { fetchMyHomeCampusId } from "@/modules/profiles/profiles-service";
import { fetchCommentsForPost } from "@/modules/comments/comments-service";
import { CommentsSection } from "@/modules/comments/components/CommentsSection";

export const metadata: Metadata = { title: "Post" };

async function PostDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [post, comments, homeCampusId] = await Promise.all([
    fetchFeedPostById(id),
    fetchCommentsForPost(id),
    fetchMyHomeCampusId(),
  ]);

  return (
    <PostDetailView
      postId={id}
      serverPost={post}
      homeCampusId={homeCampusId}
      commentsSlot={
        <CommentsSection
          postId={id}
          postAuthorId={post?.authorId ?? "preview-user"}
          postCampusId={post?.audienceCampuses[0] ?? post?.whereCampusId ?? null}
          serverComments={comments}
        />
      }
    />
  );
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
