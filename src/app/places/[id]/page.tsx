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
import { fetchIsItemSaved } from "@/modules/profiles/profiles-service";
import { SaveButton } from "@/modules/profiles/components/SaveButton";
import { fetchAdminSessionInfo } from "@/modules/admin/admin-service";
import { formatShareExcerpt } from "@/modules/core/share-utils";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { place } = await fetchPlaceDetail(id);
  if (!place) {
    return { title: "Place details" };
  }
  const description = formatShareExcerpt(
    `${place.category} · ${place.spot}${place.priceNote ? ` · ${place.priceNote}` : ""}`,
    140
  );
  return {
    title: place.name,
    description,
    openGraph: { title: `${place.name} — StudentPulse`, description, type: "website" },
  };
}

async function PlaceDetailContent({ params }: { params: Promise<{ id: string }> }) {
  await io();
  const { id } = await params;
  const renderedAtMs = getPlacesTimestampMs();
  const [{ place, reviews }, isFollowing, isSaved, adminScope] = await Promise.all([
    fetchPlaceDetail(id),
    fetchIsFollowingTarget("place", id),
    fetchIsItemSaved("place", id),
    fetchAdminSessionInfo(),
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

  const canVerifyPlace = Boolean(
    adminScope &&
      (adminScope.role === "moderator" ||
        (adminScope.modules.includes("places") &&
          adminScope.campuses.includes(place.campusId)))
  );

  return (
    <PlaceDetailScreen
      place={place}
      initialReviews={reviews}
      renderedAtMs={renderedAtMs}
      canVerifyPlace={canVerifyPlace}
      followSlot={
        <div className="flex items-center gap-1.5">
          <SaveButton targetType="place" targetId={place.id} initialSaved={isSaved} compact />
          <FollowButton
            targetType="place"
            targetId={place.id}
            label={place.name}
            initialFollowing={isFollowing}
            compact
          />
        </div>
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
