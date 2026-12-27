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
import { isCurrentUserModerator } from "@/modules/moderator/moderator-service";
import { fetchUnreadNotificationCount } from "@/modules/follow/follow-service";

export const metadata: Metadata = { title: "Me" };

async function MeContent() {
  const [profile, faculties, departments, adminScope, isModerator, unreadCount] =
    await Promise.all([
      fetchMyProfile(),
      fetchActiveFaculties(),
      fetchActiveDepartments(),
      fetchAdminSessionInfo(),
      isCurrentUserModerator(),
      fetchUnreadNotificationCount(),
    ]);

  const followEntrySlot = (
    <Link
      href="/notifications"
      className="flex min-h-[44px] items-center justify-between rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
    >
      <span>Following &amp; notifications</span>
      <span className="flex items-center gap-2">
        {unreadCount > 0 ? (
          <span className="rounded-full bg-[var(--brand-accent)] px-2 py-0.5 text-[12px] font-semibold text-white">
            {unreadCount}
          </span>
        ) : null}
        <span aria-hidden="true">→</span>
      </span>
    </Link>
  );

  const adminEntrySlot = adminScope ? (
    <Link
      href="/admin"
      className="flex min-h-[44px] items-center justify-between rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
    >
      <span>Admin console</span>
      <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  const moderatorEntrySlot = isModerator ? (
    <Link
      href="/moderator"
      className="flex min-h-[44px] items-center justify-between rounded-[8px] border border-[var(--brand-primary)] bg-[var(--surface-info)]/50 px-4 text-[15px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
    >
      <span>Moderator console</span>
      <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  return (
    <ProfileScreen
      initialProfile={profile}
      initialFaculties={faculties}
      initialDepartments={departments}
      followEntrySlot={followEntrySlot}
      adminEntrySlot={adminEntrySlot}
      moderatorEntrySlot={moderatorEntrySlot}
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
