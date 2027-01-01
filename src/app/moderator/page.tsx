import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchEscalatedComplaints,
  fetchModeratorAdmins,
  fetchModeratorAuditLog,
  fetchModeratorFareComplaints,
  fetchModeratorGeneralComplaints,
  fetchModeratorModules,
  fetchModeratorReportedYarns,
  fetchModeratorTempGrants,
  fetchPurgePreviewCounts,
  getServerTimestampMs,
  isCurrentUserModerator,
} from "@/modules/moderator/moderator-service";
import { fetchModerationReportGroups } from "@/modules/reports/reports-service";
import { ModeratorScreen } from "@/modules/moderator/components/ModeratorScreen";
import { AUDIT_PAGE_SIZE } from "@/modules/moderator/types";

export const metadata: Metadata = { title: "Moderator" };

async function ModeratorContent() {
  await io();
  const renderedAtMs = getServerTimestampMs();
  const isMod = await isCurrentUserModerator();

  if (!isMod) {
    return (
      <ModeratorScreen
        isModerator={false}
        renderedAtMs={renderedAtMs}
        serverModules={[]}
        serverAdmins={[]}
        serverGrants={[]}
        serverAudit={[]}
        serverEscalatedComplaints={[]}
        serverFareComplaints={[]}
        serverGeneralComplaints={[]}
        serverReportedYarns={[]}
        serverReports={[]}
        serverPurgePreview={{
          posts: 0,
          comments: 0,
          fareComplaints: 0,
          places: 0,
          reviews: 0,
          complaints: 0,
        }}
      />
    );
  }

  const [
    modules,
    admins,
    grants,
    audit,
    escalatedComplaints,
    fareComplaints,
    generalComplaints,
    reportedYarns,
    reports,
    purgePreview,
  ] = await Promise.all([
    fetchModeratorModules(),
    fetchModeratorAdmins(),
    fetchModeratorTempGrants(),
    fetchModeratorAuditLog({ limit: AUDIT_PAGE_SIZE, offset: 0 }),
    fetchEscalatedComplaints(),
    fetchModeratorFareComplaints(),
    fetchModeratorGeneralComplaints(),
    fetchModeratorReportedYarns(),
    fetchModerationReportGroups("open"),
    fetchPurgePreviewCounts(),
  ]);

  return (
    <ModeratorScreen
      isModerator={true}
      renderedAtMs={renderedAtMs}
      serverModules={modules}
      serverAdmins={admins}
      serverGrants={grants}
      serverAudit={audit}
      serverEscalatedComplaints={escalatedComplaints}
      serverFareComplaints={fareComplaints}
      serverGeneralComplaints={generalComplaints}
      serverReportedYarns={reportedYarns}
      serverReports={reports}
      serverPurgePreview={purgePreview}
    />
  );
}

export default function ModeratorPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading moderator console..." />}>
        <ModeratorContent />
      </Suspense>
    </AppShell>
  );
}
