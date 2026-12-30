import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { TransportSkeleton } from "@/modules/core/components/StateViews";
import {
  fetchFareBoardSummaries,
  fetchTransportRoutes,
} from "@/modules/transport/transport-service";
import { TransportBoard } from "@/modules/transport/components/TransportBoard";

export const metadata: Metadata = { title: "Transport" };

async function TransportContent() {
  const [routes, summaries] = await Promise.all([
    fetchTransportRoutes(),
    fetchFareBoardSummaries(),
  ]);

  return <TransportBoard routes={routes} serverSummaries={summaries} />;
}

export default function TransportPage() {
  return (
    <AppShell>
      <Suspense fallback={<TransportSkeleton />}>
        <TransportContent />
      </Suspense>
    </AppShell>
  );
}
