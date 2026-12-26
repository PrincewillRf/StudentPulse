import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchFeedPostById } from "@/modules/feed/feed-service";
import { fetchCommentsForPost } from "@/modules/comments/comments-service";
import { CommentsSection } from "@/modules/comments/components/CommentsSection";

export const metadata: Metadata = { title: "Thread" };

async function ThreadContent({
  params,
}: {
  params: Promise<{ id: string; commentId: string }>;
}) {
  const { id, commentId } = await params;
  const [post, comments] = await Promise.all([
    fetchFeedPostById(id),
    fetchCommentsForPost(id),
  ]);

  return (
    <div className="px-4 py-6">
      <Link
        href={`/posts/${id}`}
        className="inline-flex min-h-[44px] items-center text-[15px] text-[var(--brand-primary)] underline"
      >
        ← Back to post
      </Link>
      <h1 className="mt-2 text-[18px] font-semibold text-[var(--text)]">
        Thread
      </h1>
      <CommentsSection
        postId={id}
        postAuthorId={post?.authorId ?? "preview-user"}
        postCampusId={post?.audienceCampuses[0] ?? post?.whereCampusId ?? null}
        serverComments={comments}
        rootCommentId={commentId}
      />
    </div>
  );
}

export default function ThreadPage({
  params,
}: {
  params: Promise<{ id: string; commentId: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading thread..." />}>
        <ThreadContent params={params} />
      </Suspense>
    </AppShell>
  );
}
