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
  fetchMyAdminTempGrants,
  getAdminTimestampMs,
} from "@/modules/admin/admin-service";
import { AdminScreen } from "@/modules/admin/components/AdminScreen";

export const metadata: Metadata = { title: "Admin" };

async function AdminContent() {
  const [scope, reports, disputed, faculties, departments, tempGrants] =
    await Promise.all([
      fetchAdminSessionInfo(),
      fetchAdminOpenReports(),
      fetchAdminDisputedNotices(),
      fetchActiveFaculties(),
      fetchActiveDepartments(),
      fetchMyAdminTempGrants(),
    ]);
  const renderedAtMs = getAdminTimestampMs();

  return (
    <AdminScreen
      serverScope={scope}
      serverReports={reports}
      serverDisputed={disputed}
      serverFaculties={faculties}
      serverDepartments={departments}
      serverTempGrants={tempGrants}
      renderedAtMs={renderedAtMs}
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
