import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchPlacesList, getPlacesTimestampMs } from "@/modules/places/places-service";
import { PlacesDirectory } from "@/modules/places/components/PlacesDirectory";

export const metadata: Metadata = { title: "Places" };

async function PlacesContent() {
  await io();
  const [places, renderedAtMs] = await Promise.all([
    fetchPlacesList(),
    Promise.resolve(getPlacesTimestampMs()),
  ]);

  return <PlacesDirectory serverPlaces={places} renderedAtMs={renderedAtMs} />;
}

export default function PlacesPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading places..." />}>
        <PlacesContent />
      </Suspense>
    </AppShell>
  );
}
