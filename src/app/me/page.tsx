import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchMyProfile,
} from "@/modules/profiles/profiles-service";
import { ProfileScreen } from "@/modules/profiles/components/ProfileScreen";

export const metadata: Metadata = { title: "Me" };

async function MeContent() {
  const [profile, faculties, departments] = await Promise.all([
    fetchMyProfile(),
    fetchActiveFaculties(),
    fetchActiveDepartments(),
  ]);

  return (
    <ProfileScreen
      initialProfile={profile}
      initialFaculties={faculties}
      initialDepartments={departments}
    />
  );
}

export default function MePage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading profile..." />}>
        <MeContent />
      </Suspense>
    </AppShell>
  );
}
