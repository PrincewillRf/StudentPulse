"use client";

import { useMemo, useState } from "react";
import { EmptyState } from "@/modules/core/components/StateViews";
import { REPORT_REASONS, type ReportReason } from "@/modules/reports/types";
import { setFareComplaintVisibilityAction } from "@/modules/transport/transport-actions";
import type { FareComplaintModerationRecord } from "@/modules/transport/types";
import { setComplaintVisibilityAction } from "../complaints-actions";
import type { ComplaintModerationRecord, ComplaintRemovalSource } from "../types";

type FilterMode = "all" | "hidden" | "visible";

function formatRemovalSource(source: ComplaintRemovalSource | null): string {
  if (source === "moderator_hide") return "Hidden by moderator";
  if (source === "admin_hide") return "Hidden by admin";
  if (source === "author_delete") return "Deleted by author";
  return "Hidden";
}

function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCampusLabel(campusId: string): string {
  if (campusId === "permsite") return "Permsite";
  if (campusId === "ishieke") return "Ishieke";
  if (campusId === "presco") return "Presco";
  if (campusId === "cas") return "CAS";
  return campusId;
}

function canRestore(
  actorRole: "admin" | "moderator",
  removalSource: ComplaintRemovalSource | null
): boolean {
  if (actorRole === "moderator") return true;
  return removalSource === "admin_hide" || removalSource === null;
}

/**
 * Shared moderation panel for Fare complaints and General complaints.
 * Used on both /admin and /moderator so hidden complaints are always visible
 * with clear Undo hide / Keep hidden / Hide / Leave visible controls.
 */
export function ComplaintsModerationPanel({
  actorRole,
  isPreview,
  fareComplaints,
  generalComplaints,
  onFareComplaintsChange,
  onGeneralComplaintsChange,
  onOpenAuditLog,
}: {
  actorRole: "admin" | "moderator";
  isPreview: boolean;
  fareComplaints: FareComplaintModerationRecord[];
  generalComplaints: ComplaintModerationRecord[];
  onFareComplaintsChange: (next: FareComplaintModerationRecord[]) => void;
  onGeneralComplaintsChange: (next: ComplaintModerationRecord[]) => void;
  onOpenAuditLog?: () => void;
}) {
  const [filter, setFilter] = useState<FilterMode>("all");
  const [reasonByKey, setReasonByKey] = useState<Record<string, ReportReason>>({});
  const [keptHiddenKeys, setKeptHiddenKeys] = useState<Record<string, boolean>>({});
  const [leftVisibleKeys, setLeftVisibleKeys] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const hiddenFareCount = useMemo(
    () => fareComplaints.filter((c) => Boolean(c.removedAt)).length,
    [fareComplaints]
  );
  const hiddenGeneralCount = useMemo(
    () => generalComplaints.filter((c) => Boolean(c.removedAt)).length,
    [generalComplaints]
  );
  const totalHidden = hiddenFareCount + hiddenGeneralCount;
  const totalAll = fareComplaints.length + generalComplaints.length;
  const totalVisible = totalAll - totalHidden;

  const visibleFares = useMemo(() => {
    if (filter === "hidden") return fareComplaints.filter((c) => Boolean(c.removedAt));
    if (filter === "visible") return fareComplaints.filter((c) => !c.removedAt);
    return fareComplaints;
  }, [fareComplaints, filter]);

  const visibleGeneral = useMemo(() => {
    if (filter === "hidden") return generalComplaints.filter((c) => Boolean(c.removedAt));
    if (filter === "visible") return generalComplaints.filter((c) => !c.removedAt);
    return generalComplaints;
  }, [generalComplaints, filter]);

  const getSelectedReason = (key: string): ReportReason =>
    reasonByKey[key] ?? "Spam";

  const handleFareDecision = async (
    item: FareComplaintModerationRecord,
    decision: "hide" | "restore"
  ) => {
    const key = `fare-${item.id}`;
    const reason = getSelectedReason(key);
    setFeedback(null);
    setBusyKey(key);

    try {
      if (!isPreview) {
        const res = await setFareComplaintVisibilityAction({
          complaintId: item.id,
          routeId: item.routeId,
          decision,
          reason: decision === "hide" ? reason : undefined,
        });
        if (!res.ok) {
          setFeedback({ kind: "error", text: res.message });
          return;
        }
      }

      const next = fareComplaints.map((c) => {
        if (c.id !== item.id) return c;
        if (decision === "hide") {
          return {
            ...c,
            removedAt: new Date().toISOString(),
            removedReason: reason,
            removalSource: (actorRole === "moderator"
              ? "moderator_hide"
              : "admin_hide") as ComplaintRemovalSource,
          };
        }
        return {
          ...c,
          removedAt: null,
          removedReason: null,
          removalSource: null,
        };
      });
      onFareComplaintsChange(next);
      setKeptHiddenKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      setLeftVisibleKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      setFeedback({
        kind: "ok",
        text:
          decision === "hide"
            ? `Fare complaint hidden (${reason}) and logged${isPreview ? " (preview)" : ""}.`
            : `Fare complaint restored and logged${isPreview ? " (preview)" : ""}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleGeneralDecision = async (
    item: ComplaintModerationRecord,
    decision: "hide" | "restore"
  ) => {
    const key = `gen-${item.id}`;
    const reason = getSelectedReason(key);
    setFeedback(null);
    setBusyKey(key);

    try {
      if (!isPreview) {
        const res = await setComplaintVisibilityAction({
          complaintId: item.id,
          decision,
          reason: decision === "hide" ? reason : undefined,
        });
        if (!res.ok) {
          setFeedback({ kind: "error", text: res.message });
          return;
        }
      }

      const next = generalComplaints.map((c) => {
        if (c.id !== item.id) return c;
        if (decision === "hide") {
          return {
            ...c,
            removedAt: new Date().toISOString(),
            removedReason: reason,
            removalSource: (actorRole === "moderator"
              ? "moderator_hide"
              : "admin_hide") as ComplaintRemovalSource,
          };
        }
        return {
          ...c,
          removedAt: null,
          removedReason: null,
          removalSource: null,
        };
      });
      onGeneralComplaintsChange(next);
      setKeptHiddenKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      setLeftVisibleKeys((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      setFeedback({
        kind: "ok",
        text:
          decision === "hide"
            ? `Complaint hidden (${reason}) and logged${isPreview ? " (preview)" : ""}.`
            : `Complaint restored and logged${isPreview ? " (preview)" : ""}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const markKeepHidden = (key: string, label: string) => {
    setKeptHiddenKeys((prev) => ({ ...prev, [key]: true }));
    setFeedback({
      kind: "ok",
      text: `${label} left hidden. You can undo and restore it later from this tab.`,
    });
  };

  const markLeaveVisible = (key: string, label: string) => {
    setLeftVisibleKeys((prev) => ({ ...prev, [key]: true }));
    setFeedback({
      kind: "ok",
      text: `${label} left visible.`,
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-info)] px-3.5 py-3 text-[12px] text-[var(--text-soft)]">
        <p className="font-semibold text-[var(--text)]">
          Hidden and visible complaints ({totalHidden} hidden · {totalVisible} visible)
        </p>
        <p className="mt-1">
          Every hide or restore action is recorded permanently in the audit log.
          {actorRole === "admin"
            ? " You can restore complaints hidden by an admin; moderator hides stay protected for moderators."
            : " Moderators can restore any hidden complaint and undo admin actions from the Audit log."}
        </p>
        {onOpenAuditLog ? (
          <button
            type="button"
            onClick={onOpenAuditLog}
            className="mt-2 min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[13px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
          >
            Open Audit log &amp; Undo
          </button>
        ) : null}
      </div>

      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter complaints">
        {(
          [
            { id: "all", label: `All (${totalAll})` },
            { id: "hidden", label: `Hidden (${totalHidden})` },
            { id: "visible", label: `Visible (${totalVisible})` },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(item.id)}
              className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3.5 text-[14px] ${
                active
                  ? item.id === "hidden"
                    ? "border-[var(--status-urgent)] bg-[var(--surface-urgent)] font-semibold text-[var(--status-urgent)]"
                    : "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-semibold text-[var(--brand-accent-text)]"
                  : "border-[var(--line-strong)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-info)]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-[8px] border px-3 py-2 text-[14px] ${
            feedback.kind === "error"
              ? "border-[var(--status-urgent)]/40 bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
              : "border-[var(--brand-accent)]/40 bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {visibleFares.length === 0 && visibleGeneral.length === 0 ? (
        <EmptyState
          title={
            filter === "hidden"
              ? "No hidden complaints"
              : filter === "visible"
              ? "No visible complaints"
              : "No complaints in scope"
          }
          description={
            filter === "hidden"
              ? "When a fare or general complaint is hidden, it appears here so you can undo the hide or leave it hidden."
              : "Fare complaints and general complaints within your assigned access appear here."
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Fare complaints */}
          {visibleFares.length > 0 ? (
            <section aria-labelledby="mod-fare-complaints-heading" className="space-y-2">
              <h2
                id="mod-fare-complaints-heading"
                className="text-[15px] font-semibold text-[var(--text)]"
              >
                Fare complaints ({visibleFares.length})
              </h2>
              <ul className="space-y-3">
                {visibleFares.map((item) => {
                  const key = `fare-${item.id}`;
                  const isHidden = Boolean(item.removedAt);
                  const allowRestore = canRestore(actorRole, item.removalSource);
                  const busy = busyKey === key;

                  return (
                    <li
                      key={key}
                      className={`rounded-[10px] border p-4 ${
                        isHidden
                          ? "border-[var(--status-urgent)]/50 bg-[var(--surface-urgent)]/40"
                          : "border-[var(--line)] bg-[var(--bg)]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-[4px] px-2 py-0.5 font-semibold ${
                              isHidden
                                ? "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
                                : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                            }`}
                          >
                            {isHidden ? "Hidden" : "Visible"}
                          </span>
                          <span className="font-semibold text-[var(--text)]">
                            {item.routeLabel}
                          </span>
                          <span className="font-semibold tabular-nums text-[var(--text)]">
                            ₦{item.amountCharged.toLocaleString("en-NG")}
                          </span>
                        </div>
                        <span className="text-[var(--text-soft)]">
                          {item.authorName} · {formatDateTime(item.createdAt)}
                        </span>
                      </div>

                      <p className="mt-2 text-[15px] text-[var(--text)]">{item.note}</p>

                      {isHidden ? (
                        <div className="mt-2 space-y-1 text-[12px] text-[var(--text-soft)]">
                          <p>
                            <strong className="text-[var(--status-urgent)]">
                              {formatRemovalSource(item.removalSource)}
                            </strong>
                            {item.removedReason ? ` · Reason: ${item.removedReason}` : ""}
                            {item.removedAt ? ` · ${formatDateTime(item.removedAt)}` : ""}
                          </p>
                          {keptHiddenKeys[key] ? (
                            <p className="font-medium text-[var(--status-pending)]">
                              Left hidden
                            </p>
                          ) : null}
                          {!allowRestore ? (
                            <p className="font-medium text-[var(--status-pending)]">
                              Only a moderator can restore this complaint.
                            </p>
                          ) : null}
                        </div>
                      ) : leftVisibleKeys[key] ? (
                        <p className="mt-2 text-[12px] font-medium text-[var(--brand-accent-text)]">
                          Left visible
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {isHidden ? (
                          <>
                            <button
                              type="button"
                              disabled={busy || !allowRestore}
                              onClick={() => handleFareDecision(item, "restore")}
                              className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {busy ? "Restoring..." : "Undo hide (Restore)"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => markKeepHidden(key, "Fare complaint")}
                              className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                            >
                              Keep hidden
                            </button>
                          </>
                        ) : (
                          <>
                            <select
                              aria-label={`Hide reason for fare complaint on ${item.routeLabel}`}
                              value={getSelectedReason(key)}
                              onChange={(e) =>
                                setReasonByKey((prev) => ({
                                  ...prev,
                                  [key]: e.target.value as ReportReason,
                                }))
                              }
                              className="min-h-[44px] rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px] text-[var(--text)]"
                            >
                              {REPORT_REASONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleFareDecision(item, "hide")}
                              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
                            >
                              {busy ? "Hiding..." : "Hide"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => markLeaveVisible(key, "Fare complaint")}
                              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                            >
                              Leave visible
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* General complaints */}
          {visibleGeneral.length > 0 ? (
            <section aria-labelledby="mod-general-complaints-heading" className="space-y-2">
              <h2
                id="mod-general-complaints-heading"
                className="text-[15px] font-semibold text-[var(--text)]"
              >
                General complaints ({visibleGeneral.length})
              </h2>
              <ul className="space-y-3">
                {visibleGeneral.map((item) => {
                  const key = `gen-${item.id}`;
                  const isHidden = Boolean(item.removedAt);
                  const allowRestore = canRestore(actorRole, item.removalSource);
                  const busy = busyKey === key;

                  return (
                    <li
                      key={key}
                      className={`rounded-[10px] border p-4 ${
                        isHidden
                          ? "border-[var(--status-urgent)]/50 bg-[var(--surface-urgent)]/40"
                          : "border-[var(--line)] bg-[var(--bg)]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-[4px] px-2 py-0.5 font-semibold ${
                              isHidden
                                ? "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
                                : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                            }`}
                          >
                            {isHidden ? "Hidden" : "Visible"}
                          </span>
                          <span className="font-semibold text-[var(--text)]">
                            {item.category}
                          </span>
                          <span className="text-[var(--text-soft)]">
                            {formatCampusLabel(item.campusId)}
                          </span>
                          <span className="tabular-nums text-[var(--text-soft)]">
                            +{item.plusoneCount}
                          </span>
                          {item.escalatedToModerator ? (
                            <span className="rounded-[4px] bg-[var(--surface-pending-soft)] px-2 py-0.5 font-semibold text-[var(--status-pending)]">
                              Escalated
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[var(--text-soft)]">
                          {item.isAnonymous ? "Anonymous" : item.authorLabel} ·{" "}
                          {formatDateTime(item.createdAt)}
                        </span>
                      </div>

                      <p className="mt-2 text-[15px] text-[var(--text)]">{item.body}</p>

                      {item.escalationNote ? (
                        <p className="mt-1.5 text-[12px] text-[var(--status-pending)]">
                          Escalation note: {item.escalationNote}
                        </p>
                      ) : null}

                      {isHidden ? (
                        <div className="mt-2 space-y-1 text-[12px] text-[var(--text-soft)]">
                          <p>
                            <strong className="text-[var(--status-urgent)]">
                              {formatRemovalSource(item.removalSource)}
                            </strong>
                            {item.removedReason ? ` · Reason: ${item.removedReason}` : ""}
                            {item.removedAt ? ` · ${formatDateTime(item.removedAt)}` : ""}
                          </p>
                          {keptHiddenKeys[key] ? (
                            <p className="font-medium text-[var(--status-pending)]">
                              Left hidden
                            </p>
                          ) : null}
                          {!allowRestore ? (
                            <p className="font-medium text-[var(--status-pending)]">
                              Only a moderator can restore this complaint.
                            </p>
                          ) : null}
                        </div>
                      ) : leftVisibleKeys[key] ? (
                        <p className="mt-2 text-[12px] font-medium text-[var(--brand-accent-text)]">
                          Left visible
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {isHidden ? (
                          <>
                            <button
                              type="button"
                              disabled={busy || !allowRestore}
                              onClick={() => handleGeneralDecision(item, "restore")}
                              className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {busy ? "Restoring..." : "Undo hide (Restore)"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => markKeepHidden(key, "Complaint")}
                              className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                            >
                              Keep hidden
                            </button>
                          </>
                        ) : (
                          <>
                            <select
                              aria-label={`Hide reason for ${item.category} complaint`}
                              value={getSelectedReason(key)}
                              onChange={(e) =>
                                setReasonByKey((prev) => ({
                                  ...prev,
                                  [key]: e.target.value as ReportReason,
                                }))
                              }
                              className="min-h-[44px] rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px] text-[var(--text)]"
                            >
                              {REPORT_REASONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleGeneralDecision(item, "hide")}
                              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
                            >
                              {busy ? "Hiding..." : "Hide"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => markLeaveVisible(key, "Complaint")}
                              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                            >
                              Leave visible
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
