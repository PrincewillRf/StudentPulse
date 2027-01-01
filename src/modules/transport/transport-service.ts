import { io } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import { formatFareRangeSummary, getLagosDateString, summarizeRouteFares } from "./fare-utils";
import {
  DEFAULT_TRANSPORT_ROUTES,
  type ComplaintRemovalSource,
  type FareComplaintModerationRecord,
  type FareComplaintRecord,
  type RouteFareSummary,
  type TransportRoute,
  type TransportVoteRecord,
} from "./types";

/**
 * Parameterized server-side read helpers for the transport module.
 * Reads votes from transport_public_votes (omits user_id to keep voters private).
 */

export async function fetchCanModerateTransport(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return false;

  const { data, error } = await supabase.rpc("core_is_active_admin", {
    p_campus_id: null,
    p_module_id: "transport",
  });
  return !error && Boolean(data);
}

export async function fetchTransportRoutes(): Promise<TransportRoute[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [...DEFAULT_TRANSPORT_ROUTES];

  const { data, error } = await supabase
    .from("transport_routes")
    .select("id, from_campus_id, to_campus_id, label, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error || !data || data.length === 0) {
    return [...DEFAULT_TRANSPORT_ROUTES];
  }

  return data.map((row) => ({
    id: row.id,
    fromCampusId: row.from_campus_id,
    toCampusId: row.to_campus_id,
    label: row.label,
    sortOrder: row.sort_order,
  }));
}

export async function fetchPublicRouteVotes(
  routeId?: string
): Promise<TransportVoteRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  let query = supabase
    .from("transport_public_votes")
    .select("id, route_id, amount_naira, vote_date, created_at")
    .order("created_at", { ascending: false });

  if (routeId) {
    query = query.eq("route_id", routeId);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    routeId: row.route_id,
    amountNaira: row.amount_naira,
    voteDate: row.vote_date,
    createdAt: row.created_at,
  }));
}

export async function fetchHasVotedToday(routeId: string): Promise<number | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const today = getLagosDateString();
  const { data, error } = await supabase
    .from("transport_votes")
    .select("amount_naira")
    .eq("route_id", routeId)
    .eq("user_id", userData.user.id)
    .eq("vote_date", today)
    .maybeSingle();

  if (error || !data) return null;
  return data.amount_naira;
}

export async function fetchFareBoardSummaries(): Promise<RouteFareSummary[]> {
  const [routes, votes] = await Promise.all([
    fetchTransportRoutes(),
    fetchPublicRouteVotes(),
  ]);
  if (votes.length === 0) {
    return routes.map((route) => ({
      route,
      currentFare: null,
      voteCount: 0,
      ignoredOutliers: 0,
      previousFare: null,
      weeklyDelta: null,
      deltaLabel: null,
      deltaDirection: null,
      spread: [],
      hasEnoughVotes: false,
    }));
  }
  await io();
  const now = new Date();
  return routes.map((route) => summarizeRouteFares(route, votes, now));
}

/**
 * Named interface for Feed's "Today" bar.
 */
export async function fetchFareRangeSummary(): Promise<string> {
  const summaries = await fetchFareBoardSummaries();
  return formatFareRangeSummary(summaries);
}

/**
 * Named interface for Route detail & Step 10 Complaints ("Fares" list).
 */
export async function fetchFareComplaints(
  routeId?: string
): Promise<FareComplaintRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  let query = supabase
    .from("transport_fare_complaints")
    .select("id, route_id, author_id, amount_charged, note, created_at")
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .limit(50);

  if (routeId) {
    query = query.eq("route_id", routeId);
  }

  const [{ data: rows, error }, routes] = await Promise.all([
    query,
    fetchTransportRoutes(),
  ]);

  if (error || !rows || rows.length === 0) return [];

  const routeMap = new Map(routes.map((r) => [r.id, r.label]));
  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));
  const profiles = await fetchPublicDisplayNames(authorIds);
  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));

  return rows.map((row) => ({
    id: row.id,
    routeId: row.route_id,
    routeLabel: routeMap.get(row.route_id) ?? row.route_id,
    authorName: nameMap.get(row.author_id) ?? "Student",
    amountCharged: row.amount_charged,
    note: row.note,
    createdAt: row.created_at,
  }));
}

/**
 * Fetches both visible and hidden fare complaints for active transport admins
 * and moderators. Authorized in Postgres via transport_complaints_read RLS.
 */
export async function fetchFareComplaintsForModeration(
  limit = 100
): Promise<FareComplaintModerationRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const canModerate = await fetchCanModerateTransport();
  if (!canModerate) return [];

  const [{ data: rows, error }, routes] = await Promise.all([
    supabase
      .from("transport_fare_complaints")
      .select(
        "id, route_id, author_id, amount_charged, note, removed_at, removed_reason, removal_source, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(limit),
    fetchTransportRoutes(),
  ]);

  if (error || !rows || rows.length === 0) return [];

  const routeMap = new Map(routes.map((r) => [r.id, r.label]));
  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));
  const profiles = await fetchPublicDisplayNames(authorIds);
  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));

  const mapped: FareComplaintModerationRecord[] = rows.map((row) => ({
    id: row.id,
    routeId: row.route_id,
    routeLabel: routeMap.get(row.route_id) ?? row.route_id,
    authorName: nameMap.get(row.author_id) ?? "Student",
    amountCharged: row.amount_charged,
    note: row.note,
    createdAt: row.created_at,
    removedAt: row.removed_at ?? null,
    removedReason: row.removed_reason ?? null,
    removalSource: (row.removal_source as ComplaintRemovalSource | null) ?? null,
  }));

  // Show hidden complaints first so admins/moderators spot Undo / Keep hidden reviews immediately.
  return mapped.sort((a, b) => {
    const aHidden = a.removedAt ? 0 : 1;
    const bHidden = b.removedAt ? 0 : 1;
    if (aHidden !== bHidden) return aHidden - bHidden;
    const aTime = Date.parse(a.removedAt ?? a.createdAt) || 0;
    const bTime = Date.parse(b.removedAt ?? b.createdAt) || 0;
    return bTime - aTime;
  });
}

