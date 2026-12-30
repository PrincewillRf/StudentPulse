import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState, LoadingState } from "@/modules/core/components/StateViews";
import { fetchMySavedItems } from "@/modules/profiles/profiles-service";
import { SaveButton } from "@/modules/profiles/components/SaveButton";
import { fetchFeedPostsByIds } from "@/modules/feed/feed-service";
import { getPostTypeLabel } from "@/modules/feed/feed-utils";
import { fetchPlacesByIds } from "@/modules/places/places-service";

export const metadata: Metadata = { title: "Saved" };

async function SavedContent() {
  await io();
  const saved = await fetchMySavedItems();
  const postIds = saved.filter((s) => s.targetType === "post").map((s) => s.targetId);
  const placeIds = saved.filter((s) => s.targetType === "place").map((s) => s.targetId);

  const [posts, places] = await Promise.all([
    fetchFeedPostsByIds(postIds),
    fetchPlacesByIds(placeIds),
  ]);

  const isEmpty = posts.length === 0 && places.length === 0;

  return (
    <div className="pb-10">
      <div className="border-b border-[var(--line)] px-4 py-3 md:px-6">
        <Link
          href="/me"
          className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-[var(--brand-primary)] underline"
        >
          ← Back to Me
        </Link>
        <h1 className="text-[18px] font-semibold text-[var(--text)]">Saved</h1>
        <p className="text-[12px] text-[var(--text-soft)]">
          Posts and places you bookmarked to check later.
        </p>
      </div>

      {isEmpty ? (
        <EmptyState
          title="Nothing saved yet"
          description="Tap Save on any post or place to bookmark it here."
        />
      ) : (
        <div className="space-y-6 px-4 py-4 md:px-6">
          {posts.length > 0 ? (
            <section>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Saved posts</h2>
              <ul className="mt-2 divide-y divide-[var(--line)] rounded-[10px] border border-[var(--line)]">
                {posts.map((post) => (
                  <li key={post.id} className="flex items-start justify-between gap-3 p-4">
                    <Link href={`/posts/${post.id}`} className="min-w-0 flex-1 space-y-1">
                      <p className="text-[12px] text-[var(--text-soft)]">
                        {getPostTypeLabel(post.type)} · {post.authorName}
                      </p>
                      <p className="line-clamp-2 text-[15px] text-[var(--text)]">{post.body}</p>
                    </Link>
                    <SaveButton targetType="post" targetId={post.id} initialSaved compact />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {places.length > 0 ? (
            <section>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Saved places</h2>
              <ul className="mt-2 divide-y divide-[var(--line)] rounded-[10px] border border-[var(--line)]">
                {places.map((place) => (
                  <li key={place.id} className="flex items-center justify-between gap-3 p-4">
                    <Link href={`/places/${place.id}`} className="min-w-0 flex-1">
                      <p className="text-[15px] font-medium text-[var(--text)]">{place.name}</p>
                      <p className="text-[12px] text-[var(--text-soft)]">
                        {place.category} · {place.campusId}
                      </p>
                    </Link>
                    <SaveButton targetType="place" targetId={place.id} initialSaved compact />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function SavedPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading saved items..." />}>
        <SavedContent />
      </Suspense>
    </AppShell>
  );
}
