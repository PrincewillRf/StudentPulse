import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { fetchMyHomeCampusId } from "@/modules/profiles/profiles-service";
import { fetchFareComplaints } from "@/modules/transport/transport-service";
import { fetchAdminSessionInfo } from "@/modules/admin/admin-service";
import { fetchGeneralComplaints } from "@/modules/complaints/complaints-service";
import { ComplaintsScreen } from "@/modules/complaints/components/ComplaintsScreen";

export const metadata: Metadata = { title: "Complaints" };

async function ComplaintsContent() {
  await io();
  const [complaints, fareComplaints, homeCampusId, adminScope] = await Promise.all([
    fetchGeneralComplaints(),
    fetchFareComplaints(),
    fetchMyHomeCampusId(),
    fetchAdminSessionInfo(),
  ]);

  const canModerateComplaints = Boolean(
    adminScope &&
      (adminScope.role === "moderator" || adminScope.modules.includes("complaints"))
  );

  return (
    <ComplaintsScreen
      serverComplaints={complaints}
      fareComplaints={fareComplaints}
      defaultCampusId={homeCampusId}
      canModerateComplaints={canModerateComplaints}
    />
  );
}

export default function ComplaintsPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading complaints..." />}>
        <ComplaintsContent />
      </Suspense>
    </AppShell>
  );
}
