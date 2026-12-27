import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState, LoadingState } from "@/modules/core/components/StateViews";
import { fetchMyPosts } from "@/modules/feed/feed-service";
import { formatPostAge, getPostTypeLabel } from "@/modules/feed/feed-utils";

export const metadata: Metadata = { title: "My posts" };

async function MyPostsContent() {
  await io();
  const posts = await fetchMyPosts();

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div>
          <Link
            href="/me"
            className="inline-flex min-h-[32px] items-center text-[13px] text-[var(--brand-primary)] underline"
          >
            ← Back to Me
          </Link>
          <h1 className="text-[18px] font-semibold text-[var(--text)]">My posts</h1>
        </div>
        <Link
          href="/new-post"
          className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
        >
          New post
        </Link>
      </div>

      {posts.length === 0 ? (
        <EmptyState
          title="You have not posted yet"
          description="Share a campus notice, event, deal, or lost item and it will show up here."
          action={
            <Link
              href="/new-post"
              className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
            >
              Create your first post
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {posts.map((post) => (
            <li key={post.id} className="px-4 py-4 md:px-6">
              <Link href={`/posts/${post.id}`} className="block space-y-1.5 hover:opacity-85">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                  <span>
                    <strong className="text-[var(--text)]">{getPostTypeLabel(post.type)}</strong> ·{" "}
                    {formatPostAge(post.createdAt)}
                  </span>
                  {post.isHiddenByReports ? (
                    <span className="font-medium text-[var(--status-urgent)]">
                      Hidden after reports (under review)
                    </span>
                  ) : post.removedAt ? (
                    <span className="font-medium text-[var(--status-pending)]">
                      Removed
                    </span>
                  ) : (
                    <span className="text-[var(--status-verified)]">Live</span>
                  )}
                </div>
                <p className="line-clamp-2 text-[15px] text-[var(--text)]">{post.body}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MyPostsPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading your posts..." />}>
        <MyPostsContent />
      </Suspense>
    </AppShell>
  );
}
