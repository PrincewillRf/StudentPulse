import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState, LoadingState } from "@/modules/core/components/StateViews";
import { fetchPlaceDetail, getPlacesTimestampMs } from "@/modules/places/places-service";
import { PlaceDetailScreen } from "@/modules/places/components/PlaceDetailScreen";
import { fetchIsFollowingTarget } from "@/modules/follow/follow-service";
import { FollowButton } from "@/modules/follow/components/FollowButton";

export const metadata: Metadata = { title: "Place details" };

async function PlaceDetailContent({ params }: { params: Promise<{ id: string }> }) {
  await io();
  const { id } = await params;
  const renderedAtMs = getPlacesTimestampMs();
  const [{ place, reviews }, isFollowing] = await Promise.all([
    fetchPlaceDetail(id),
    fetchIsFollowingTarget("place", id),
  ]);

  if (!place) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Place not found"
          description="This place may have been removed or the link may be out of date."
          action={
            <Link
              href="/places"
              className="inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium text-[var(--brand-primary)]"
            >
              Back to places
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <PlaceDetailScreen
      place={place}
      initialReviews={reviews}
      renderedAtMs={renderedAtMs}
      followSlot={
        <FollowButton
          targetType="place"
          targetId={place.id}
          label={place.name}
          initialFollowing={isFollowing}
          compact
        />
      }
    />
  );
}

export default function PlaceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading place..." />}>
        <PlaceDetailContent params={params} />
      </Suspense>
    </AppShell>
  );
}
