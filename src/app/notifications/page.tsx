import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchActiveDepartments } from "@/modules/profiles/profiles-service";
import {
  fetchMyFollows,
  fetchMyNotifications,
} from "@/modules/follow/follow-service";
import { NotificationsScreen } from "@/modules/follow/components/NotificationsScreen";

export const metadata: Metadata = { title: "Following & notifications" };

async function NotificationsContent() {
  await io();
  const [notifications, follows, departments] = await Promise.all([
    fetchMyNotifications(),
    fetchMyFollows(),
    fetchActiveDepartments(),
  ]);

  return (
    <NotificationsScreen
      serverNotifications={notifications}
      serverFollows={follows}
      departments={departments.map((d) => ({
        id: d.id,
        name: d.name,
        campusId: d.campusId,
      }))}
    />
  );
}

export default function NotificationsPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading notifications..." />}>
        <NotificationsContent />
      </Suspense>
    </AppShell>
  );
}
