import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { CAMPUSES } from "@/modules/core/config";
import { AppShell } from "@/modules/core/components/AppShell";
import { EmptyState, LoadingState } from "@/modules/core/components/StateViews";
import { fetchMyComplaints } from "@/modules/complaints/complaints-service";
import { getComplaintStatusLabel } from "@/modules/complaints/complaints-utils";
import type { ComplaintStatus } from "@/modules/complaints/types";

export const metadata: Metadata = { title: "My complaints" };

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c.label]));

function statusClass(status: ComplaintStatus): string {
  if (status === "resolved") return "text-[var(--status-resolved)]";
  if (status === "looking_at") return "text-[var(--status-pending)]";
  return "text-[var(--text-soft)]";
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-NG", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

async function MyComplaintsContent() {
  await io();
  const complaints = await fetchMyComplaints();

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div>
          <Link
            href="/me"
            className="inline-flex min-h-[44px] items-center text-[13px] text-[var(--brand-primary)] underline"
          >
            ← Back to Me
          </Link>
          <h1 className="text-[18px] font-semibold text-[var(--text)]">My complaints</h1>
        </div>
        <Link
          href="/complaints"
          className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
        >
          View all complaints
        </Link>
      </div>

      {complaints.length === 0 ? (
        <EmptyState
          title="No complaints submitted yet"
          description="Complaints you submit—including anonymous ones—appear privately here so you can follow their status."
          action={
            <Link
              href="/complaints"
              className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
            >
              Go to Complaints
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {complaints.map((item) => (
            <li key={item.id} className="space-y-1.5 px-4 py-4 md:px-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                <span>
                  <strong className="text-[var(--text)]">{item.category}</strong> ·{" "}
                  {CAMPUS_MAP.get(item.campusId) ?? item.campusId} · {formatDate(item.createdAt)}
                  {item.isAnonymous ? " · Posted anonymously" : ""}
                </span>
                <span className={`font-medium ${statusClass(item.status)}`}>
                  {item.removedAt ? "Hidden" : getComplaintStatusLabel(item.status)}
                </span>
              </div>

              <p className="text-[15px] text-[var(--text)]">{item.body}</p>

              <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-soft)]">
                <span>
                  {item.plusoneCount} {item.plusoneCount === 1 ? "support" : "supports"}
                </span>
                {item.escalatedToModerator ? (
                  <span className="font-medium text-[var(--status-urgent)]">
                    Escalated to moderator
                  </span>
                ) : null}
                {item.removedAt && item.removedReason ? (
                  <span className="text-[var(--status-pending)]">
                    Reason: {item.removedReason}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MyComplaintsPage() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading your complaints..." />}>
        <MyComplaintsContent />
      </Suspense>
    </AppShell>
  );
}
