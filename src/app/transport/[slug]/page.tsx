import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  fetchCanModerateTransport,
  fetchFareComplaints,
  fetchHasVotedToday,
  fetchPublicRouteVotes,
  fetchTransportRoutes,
} from "@/modules/transport/transport-service";
import { RouteDetailScreen } from "@/modules/transport/components/RouteDetailScreen";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const routes = await fetchTransportRoutes();
  const route = routes.find((r) => r.id === slug);
  if (!route) {
    return { title: "Route fare" };
  }
  const title = `${route.label} fare`;
  const description = `Check and report the latest student fare for ${route.label} on StudentPulse.`;
  return {
    title,
    description,
    openGraph: { title: `${title} — StudentPulse`, description, type: "website" },
  };
}

async function RouteDetailContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const routes = await fetchTransportRoutes();
  const route = routes.find((r) => r.id === slug);

  if (!route) {
    notFound();
  }

  const [votes, complaints, myVoteToday, canModerateFares] = await Promise.all([
    fetchPublicRouteVotes(route.id),
    fetchFareComplaints(route.id),
    fetchHasVotedToday(route.id),
    fetchCanModerateTransport(),
  ]);

  return (
    <RouteDetailScreen
      route={route}
      serverVotes={votes}
      serverComplaints={complaints}
      serverMyVoteToday={myVoteToday}
      canModerateFares={canModerateFares}
    />
  );
}

export default function RouteDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading route..." />}>
        <RouteDetailContent params={params} />
      </Suspense>
    </AppShell>
  );
}
