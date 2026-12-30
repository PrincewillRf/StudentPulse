"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { ReportDialog } from "@/modules/reports/components/ReportDialog";
import type { FareComplaintRecord } from "@/modules/transport/types";
import {
  adminEscalateComplaintAction,
  adminSetComplaintStatusAction,
  createComplaintAction,
  toggleComplaintPlusoneAction,
} from "../complaints-actions";
import {
  applyOptimisticPlusone,
  filterComplaints,
  getComplaintStatusLabel,
  sortComplaintsBySupport,
  validateCreateComplaintInput,
} from "../complaints-utils";
import { SEED_PREVIEW_COMPLAINTS } from "../preview-store";
import {
  COMPLAINT_CATEGORIES,
  type ComplaintCategory,
  type ComplaintRecord,
  type ComplaintStatus,
} from "../types";

type ComplaintsTab = "general" | "fares";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

function statusClass(status: ComplaintStatus): string {
  if (status === "resolved") return "text-[var(--status-resolved)]";
  if (status === "looking_at") return "text-[var(--status-pending)]";
  return "text-[var(--text-soft)]";
}

function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG")}`;
}

/**
 * Step 10 Complaints screen:
 * - Two tabs: General (Transport, Hostel, Facilities, Other) and Fares (from transport interface).
 * - +1 support sorting (highest rises to the top) with optimistic update & rollback.
 * - Form: category, campus (defaults to home campus), text, and "Post as: My name / Anonymous"
 *   (no explanatory note on the toggle — covered by Terms and Privacy Policy).
 * - Admins see status controls and "Ask moderator to act"; never see anonymous author identities.
 */
export function ComplaintsScreen({
  serverComplaints,
  fareComplaints,
  defaultCampusId,
  canModerateComplaints = false,
}: {
  serverComplaints: ComplaintRecord[];
  fareComplaints: FareComplaintRecord[];
  defaultCampusId: string | null;
  canModerateComplaints?: boolean;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [activeTab, setActiveTab] = useState<ComplaintsTab>("general");
  const [complaints, setComplaints] = useState<ComplaintRecord[]>(
    isPreview ? SEED_PREVIEW_COMPLAINTS : serverComplaints
  );
  const [campusFilter, setCampusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<ComplaintCategory | "all">("all");

  // New complaint form
  const [formOpen, setFormOpen] = useState(false);
  const [category, setCategory] = useState<ComplaintCategory>("Facilities");
  const [campusId, setCampusId] = useState(defaultCampusId || CAMPUSES[0].id);
  const [body, setBody] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [reportTargetId, setReportTargetId] = useState<{ id: string; campusId: string } | null>(
    null
  );

  const filteredGeneral = useMemo(
    () =>
      filterComplaints(complaints, {
        campusId: campusFilter,
        category: categoryFilter,
      }),
    [complaints, campusFilter, categoryFilter]
  );

  const handleTogglePlusone = async (target: ComplaintRecord) => {
    setFeedback(null);
    if (!isPreview && !user) {
      openLoginPrompt("support a complaint");
      return;
    }

    const previous = target;
    const optimistic = applyOptimisticPlusone(target);
    setComplaints((prev) =>
      sortComplaintsBySupport(prev.map((c) => (c.id === target.id ? optimistic : c)))
    );

    if (isPreview) return;

    setBusyId(`plus-${target.id}`);
    const res = await toggleComplaintPlusoneAction(target.id);
    setBusyId(null);

    if (!res.ok) {
      // Roll back optimistic update if server refuses.
      setComplaints((prev) =>
        sortComplaintsBySupport(prev.map((c) => (c.id === target.id ? previous : c)))
      );
      setFeedback({ kind: "error", text: res.message });
      return;
    }

    setComplaints((prev) =>
      sortComplaintsBySupport(
        prev.map((c) =>
          c.id === target.id
            ? { ...c, hasMyPlusone: res.hasPlusone, plusoneCount: res.plusoneCount }
            : c
        )
      )
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isPreview && !user) {
      openLoginPrompt("post a complaint");
      return;
    }

    const check = validateCreateComplaintInput({ category, campusId, body });
    if (!check.ok) {
      setFeedback({ kind: "error", text: check.message });
      return;
    }

    if (isPreview) {
      const next: ComplaintRecord = {
        id: `preview-cmp-${complaints.length + 1}`,
        publicAuthorId: isAnonymous ? null : "preview-me",
        authorLabel: isAnonymous ? "Anonymous" : "You",
        category,
        campusId,
        body: body.trim(),
        isAnonymous,
        status: "open",
        escalatedToModerator: false,
        plusoneCount: 0,
        hasMyPlusone: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setComplaints((prev) => sortComplaintsBySupport([next, ...prev]));
      setBody("");
      setIsAnonymous(false);
      setFormOpen(false);
      setFeedback({ kind: "ok", text: "Complaint posted (preview)." });
      return;
    }

    setBusyId("create");
    const res = await createComplaintAction({
      category,
      campusId,
      body,
      isAnonymous,
    });
    setBusyId(null);

    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }

    const created: ComplaintRecord = {
      id: res.complaintId,
      publicAuthorId: isAnonymous ? null : (user?.id ?? null),
      authorLabel: isAnonymous ? "Anonymous" : "You",
      category,
      campusId,
      body: body.trim(),
      isAnonymous,
      status: "open",
      escalatedToModerator: false,
      plusoneCount: 0,
      hasMyPlusone: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setComplaints((prev) => sortComplaintsBySupport([created, ...prev]));
    setBody("");
    setIsAnonymous(false);
    setFormOpen(false);
    setFeedback({ kind: "ok", text: "Complaint posted." });
  };

  const handleSetStatus = async (item: ComplaintRecord, status: ComplaintStatus) => {
    setFeedback(null);
    setBusyId(`status-${item.id}`);
    const res = await adminSetComplaintStatusAction({ complaintId: item.id, status });
    setBusyId(null);
    if (!res.ok) return setFeedback({ kind: "error", text: res.message });

    setComplaints((prev) =>
      prev.map((c) => (c.id === item.id ? { ...c, status } : c))
    );
    setFeedback({ kind: "ok", text: `Status updated to "${getComplaintStatusLabel(status)}".` });
  };

  const handleEscalate = async (item: ComplaintRecord) => {
    setFeedback(null);
    setBusyId(`esc-${item.id}`);
    const res = await adminEscalateComplaintAction({ complaintId: item.id });
    setBusyId(null);
    if (!res.ok) return setFeedback({ kind: "error", text: res.message });

    setComplaints((prev) =>
      prev.map((c) => (c.id === item.id ? { ...c, escalatedToModerator: true } : c))
    );
    setFeedback({ kind: "ok", text: "Moderator notified to review this complaint." });
  };

  return (
    <div className="pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--text)]">Complaints</h1>
          <p className="text-[12px] text-[var(--text-soft)]">
            Fares and general campus issues, ranked by +1 support.
          </p>
        </div>
        {activeTab === "general" ? (
          <button
            type="button"
            onClick={() => {
              if (!isPreview && !user) {
                openLoginPrompt("post a complaint");
                return;
              }
              setFormOpen((prev) => !prev);
            }}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            {formOpen ? "Close form" : "+ New complaint"}
          </button>
        ) : (
          <Link
            href="/transport"
            className="inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
          >
            Report fare on Transport
          </Link>
        )}
      </div>

      {/* Tabs: General | Fares */}
      <div role="tablist" aria-label="Complaint lists" className="flex border-b border-[var(--line)] px-2 md:px-4">
        {(
          [
            { id: "general", label: "General" },
            { id: "fares", label: "Fares" },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[44px] cursor-pointer px-4 text-[15px] transition-colors ${
                isActive
                  ? "font-semibold text-[var(--brand-accent-text)]"
                  : "text-[var(--text-soft)] hover:text-[var(--text)]"
              }`}
            >
              {tab.label}
              {isActive ? (
                <span
                  className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--brand-accent)]"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {feedback ? (
        <div
          role="status"
          className={`mx-4 mt-4 rounded-[8px] px-3 py-2 text-[13px] md:mx-6 ${
            feedback.kind === "ok"
              ? "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
              : "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* New General complaint form */}
      {activeTab === "general" && formOpen ? (
        <form
          onSubmit={handleCreate}
          className="mx-4 mt-4 space-y-3 rounded-[10px] border border-[var(--line)] p-4 md:mx-6"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cmp-category" className="block text-[12px] font-medium">
                Category
              </label>
              <select
                id="cmp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
              >
                {COMPLAINT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cmp-campus" className="block text-[12px] font-medium">
                Campus
              </label>
              <select
                id="cmp-campus"
                value={campusId}
                onChange={(e) => setCampusId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
              >
                {CAMPUSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="cmp-body" className="block text-[12px] font-medium">
              Complaint
            </label>
            <textarea
              id="cmp-body"
              required
              rows={3}
              maxLength={600}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Describe the issue clearly without naming private individuals."
              className="mt-1 block w-full rounded-[8px] border border-[var(--line)] px-3 py-2 text-[15px]"
            />
          </div>

          {/* Per StudentPulseDes.md: NO explanatory note on this toggle. */}
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend className="mr-1 text-[13px] font-medium text-[var(--text)]">
              Post as:
            </legend>
            <button
              type="button"
              onClick={() => setIsAnonymous(false)}
              className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                !isAnonymous
                  ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                  : "border-[var(--line)] text-[var(--text-soft)]"
              }`}
            >
              My name
            </button>
            <button
              type="button"
              onClick={() => setIsAnonymous(true)}
              className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                isAnonymous
                  ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                  : "border-[var(--line)] text-[var(--text-soft)]"
              }`}
            >
              Anonymous
            </button>
          </fieldset>

          <button
            type="submit"
            disabled={busyId === "create"}
            className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-5 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
          >
            {busyId === "create" ? "Posting..." : "Post complaint"}
          </button>
        </form>
      ) : null}

      {/* General tab */}
      {activeTab === "general" ? (
        <div className="space-y-4 px-4 py-4 md:px-6">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <select
              aria-label="Filter complaints by campus"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px] text-[var(--text)] sm:w-auto"
            >
              <option value="all">All campuses</option>
              {CAMPUSES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter complaints by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as ComplaintCategory | "all")}
              className="min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px] text-[var(--text)] sm:w-auto"
            >
              <option value="all">All categories</option>
              {COMPLAINT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {filteredGeneral.length === 0 ? (
            <EmptyState
              title="No complaints in this view"
              description="Raise a hostel, water, lighting, or shuttle issue so other students can add +1 support."
            />
          ) : (
            <ul className="space-y-3">
              {filteredGeneral.map((item) => {
                const campus = CAMPUS_MAP.get(item.campusId);
                return (
                  <li key={item.id} className="rounded-[10px] border border-[var(--line-strong)]/60 bg-[var(--bg)] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-soft)]">
                          <span className="font-medium text-[var(--text)]">{item.category}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            {campus ? (
                              <span
                                className="inline-block h-2 w-2 rounded-full"
                                style={{ backgroundColor: campus.dotColorVar }}
                                aria-hidden="true"
                              />
                            ) : null}
                            {campus?.label ?? item.campusId}
                          </span>
                          <span>·</span>
                          <span>{item.authorLabel}</span>
                          <span>·</span>
                          <span className={`font-medium ${statusClass(item.status)}`}>
                            {getComplaintStatusLabel(item.status)}
                          </span>
                          {item.escalatedToModerator ? (
                            <span className="font-medium text-[var(--status-urgent)]">
                              · Escalated
                            </span>
                          ) : null}
                        </p>

                        <p className="mt-2 whitespace-pre-wrap text-[15px] text-[var(--text)]">
                          {item.body}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!isPreview && !user) return openLoginPrompt("report this complaint");
                              setReportTargetId({ id: item.id, campusId: item.campusId });
                            }}
                            className="min-h-[44px] cursor-pointer text-[12px] text-[var(--text-soft)] hover:text-[var(--text)]"
                          >
                            Report
                          </button>

                          {canModerateComplaints ? (
                            <>
                              <select
                                aria-label="Set complaint status"
                                value={item.status}
                                disabled={busyId === `status-${item.id}`}
                                onChange={(e) =>
                                  handleSetStatus(item, e.target.value as ComplaintStatus)
                                }
                                className="min-h-[44px] rounded-[6px] border border-[var(--line)] px-2 text-[12px]"
                              >
                                <option value="open">Open</option>
                                <option value="looking_at">Being looked at</option>
                                <option value="resolved">Resolved</option>
                              </select>
                              <button
                                type="button"
                                disabled={
                                  busyId === `esc-${item.id}` || item.escalatedToModerator
                                }
                                onClick={() => handleEscalate(item)}
                                className="min-h-[44px] cursor-pointer rounded-[6px] border border-[var(--status-urgent)] px-2.5 text-[12px] font-medium text-[var(--status-urgent)] disabled:opacity-50"
                              >
                                Ask moderator to act
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyId === `plus-${item.id}`}
                        onClick={() => handleTogglePlusone(item)}
                        aria-pressed={item.hasMyPlusone}
                        aria-label={`${item.hasMyPlusone ? "Remove +1 support" : "Add +1 support"} (${item.plusoneCount} supporters)`}
                        className={`flex min-h-[56px] min-w-[60px] shrink-0 cursor-pointer flex-col items-center justify-center rounded-[8px] border text-[14px] font-bold tabular-nums transition-colors disabled:opacity-60 ${
                          item.hasMyPlusone
                            ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                            : "border-[var(--line-strong)] bg-[var(--surface-muted)] text-[var(--text)] hover:border-[var(--brand-accent)] hover:bg-[var(--brand-accent-tint)]"
                        }`}
                      >
                        <span>+1</span>
                        <span className="text-[12px] font-semibold">{item.plusoneCount}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        /* Fares tab (from transport module's named interface) */
        <div className="px-4 py-4 md:px-6">
          {fareComplaints.length === 0 ? (
            <EmptyState
              title="No fare complaints yet"
              description="Open any route on the Transport tab to report overcharging."
            />
          ) : (
            <ul className="space-y-3">
              {fareComplaints.map((fc) => (
                <li key={fc.id} className="rounded-[10px] border border-[var(--line)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        {fc.routeLabel}
                      </p>
                      <p className="text-[12px] text-[var(--text-soft)]">
                        {fc.authorName}
                      </p>
                    </div>
                    <span className="shrink-0 text-[15px] font-semibold text-[var(--status-urgent)] tabular-nums">
                      {formatNaira(fc.amountCharged)}
                    </span>
                  </div>
                  <p className="mt-2 text-[14px] text-[var(--text)]">{fc.note}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {reportTargetId ? (
        <ReportDialog
          isOpen={true}
          targetType="complaint"
          targetId={reportTargetId.id}
          campusId={reportTargetId.campusId}
          onClose={() => setReportTargetId(null)}
        />
      ) : null}
    </div>
  );
}
