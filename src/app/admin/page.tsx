import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
} from "@/modules/profiles/profiles-service";
import {
  fetchAdminDisputedNotices,
  fetchAdminOpenReports,
  fetchAdminSessionInfo,
} from "@/modules/admin/admin-service";
import { AdminScreen } from "@/modules/admin/components/AdminScreen";

export const metadata: Metadata = { title: "Admin" };

async function AdminContent() {
  const [scope, reports, disputed, faculties, departments] = await Promise.all([
    fetchAdminSessionInfo(),
    fetchAdminOpenReports(),
    fetchAdminDisputedNotices(),
    fetchActiveFaculties(),
    fetchActiveDepartments(),
  ]);

  return (
    <AdminScreen
      serverScope={scope}
      serverReports={reports}
      serverDisputed={disputed}
      serverFaculties={faculties}
      serverDepartments={departments}
    />
  );
}

export default function AdminPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading admin console..." />}>
        <AdminContent />
      </Suspense>
    </AppShell>
  );
}
