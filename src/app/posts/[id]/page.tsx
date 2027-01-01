import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchFeedPostById } from "@/modules/feed/feed-service";
import { PostDetailView } from "@/modules/feed/components/PostDetailView";
import { fetchMyHomeCampusId, fetchIsItemSaved } from "@/modules/profiles/profiles-service";
import { SaveButton } from "@/modules/profiles/components/SaveButton";
import { fetchCommentsForPost } from "@/modules/comments/comments-service";
import { CommentsSection } from "@/modules/comments/components/CommentsSection";
import { fetchIsFollowingTarget } from "@/modules/follow/follow-service";
import { FollowButton } from "@/modules/follow/components/FollowButton";
import { fetchIsYarnEnabled } from "@/modules/messages/messages-service";

export const metadata: Metadata = { title: "Post" };

async function PostDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [post, comments, homeCampusId, isFollowing, isSaved, yarnEnabled] =
    await Promise.all([
      fetchFeedPostById(id),
      fetchCommentsForPost(id),
      fetchMyHomeCampusId(),
      fetchIsFollowingTarget("post", id),
      fetchIsItemSaved("post", id),
      fetchIsYarnEnabled(),
    ]);

  return (
    <PostDetailView
      postId={id}
      serverPost={post}
      homeCampusId={homeCampusId}
      yarnEnabled={yarnEnabled}
      followSlot={
        post ? (
          <div className="flex items-center gap-1.5">
            <SaveButton targetType="post" targetId={post.id} initialSaved={isSaved} compact />
            <FollowButton
              targetType="post"
              targetId={post.id}
              label={post.body.slice(0, 60)}
              initialFollowing={isFollowing}
              compact
            />
          </div>
        ) : null
      }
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
