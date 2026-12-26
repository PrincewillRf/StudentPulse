import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchMyProfile,
} from "@/modules/profiles/profiles-service";
import { ProfileScreen } from "@/modules/profiles/components/ProfileScreen";
import { fetchAdminSessionInfo } from "@/modules/admin/admin-service";

export const metadata: Metadata = { title: "Me" };

async function MeContent() {
  const [profile, faculties, departments, adminScope] = await Promise.all([
    fetchMyProfile(),
    fetchActiveFaculties(),
    fetchActiveDepartments(),
    fetchAdminSessionInfo(),
  ]);

  const adminEntrySlot = adminScope ? (
    <Link
      href="/admin"
      className="flex min-h-[44px] items-center justify-between rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
    >
      <span>Admin console</span>
      <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  return (
    <ProfileScreen
      initialProfile={profile}
      initialFaculties={faculties}
      initialDepartments={departments}
      adminEntrySlot={adminEntrySlot}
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
