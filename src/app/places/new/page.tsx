import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchMyHomeCampusId } from "@/modules/profiles/profiles-service";
import { fetchPlacesList } from "@/modules/places/places-service";
import { AddPlaceForm } from "@/modules/places/components/AddPlaceForm";

export const metadata: Metadata = { title: "Add a place" };

async function AddPlaceContent() {
  await io();
  const [places, homeCampusId] = await Promise.all([
    fetchPlacesList(),
    fetchMyHomeCampusId(),
  ]);

  return (
    <AddPlaceForm existingPlaces={places} defaultCampusId={homeCampusId} />
  );
}

export default function NewPlacePage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading form..." />}>
        <AddPlaceContent />
      </Suspense>
    </AppShell>
  );
}
