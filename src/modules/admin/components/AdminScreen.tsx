"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { REPORT_REASONS, type ReportReason } from "@/modules/reports/types";
import type { DisputedNoticeItem } from "@/modules/feed/types";
import {
  loadPreviewDepartments,
  loadPreviewFaculties,
  savePreviewDepartments,
  savePreviewFaculties,
} from "@/modules/profiles/public-preview";
import type { DepartmentRecord, FacultyRecord } from "@/modules/profiles/types";
import {
  hideDisputedNoticeAction,
  mergeNameRecordsAction,
  renameNameRecordAction,
  requestTempPrivilegeAction,
  resolveReportAction,
  sendPasswordResetLinkWithGrantAction,
} from "../admin-actions";
import {
  filterByAdminCampusScope,
  formatAdminScopeBanner,
  truncatePreview,
} from "../admin-utils";
import {
  PREVIEW_ADMIN_SCOPE,
  SEED_PREVIEW_DISPUTED,
  SEED_PREVIEW_REPORTS,
} from "../preview-store";
import type {
  AdminReportQueueItem,
  AdminScopeBannerInfo,
  AdminTempGrantRow,
} from "../types";

const PRIVILEGE_LABELS: Record<string, string> = {
  send_password_reset: "Send password reset link",
  cross_campus_review: "Cross-campus review access",
  bulk_name_cleanup: "Bulk faculty/department cleanup",
};

function formatGrantExpiry(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const diffMin = Math.round((ms - nowMs) / 60000);
  if (diffMin <= 0) return "Expired";
  if (diffMin < 60) return `Ends in ${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `Ends in ${hrs}h ${diffMin % 60}m`;
  const days = Math.floor(hrs / 24);
  return `Ends in ${days}d ${hrs % 24}h`;
}

type AdminTab = "queue" | "names" | "request";

const TEMP_PRIVILEGE_OPTIONS = [
  { value: "send_password_reset", label: "Send password reset link to a student" },
  { value: "cross_campus_review", label: "Temporary cross-campus review access" },
  { value: "bulk_name_cleanup", label: "Bulk faculty/department name cleanup" },
] as const;

function getReportTargetHref(item: AdminReportQueueItem): string | null {
  if (item.targetType === "post") return `/posts/${item.targetId}`;
  if (item.targetType === "place") return `/places/${item.targetId}`;
  if (item.targetType === "complaint") return `/complaints`;
  return null;
}

/**
 * Step 6 Minimal Admin console:
 * - Visible ONLY to admins and moderators (enforced in DB and screen).
 * - Scope banner at top naming exact assigned campuses & modules.
 * - Reports queue (posts & comments) + Disputed notices (marked separately).
 * - Actions labelled Hide (soft delete + reason) and Keep on every queue.
 * - Name management: rename or merge faculty/department records on own campuses.
 * - No freeze, rollback, or temporary-privilege controls (moderator-only / Step 8).
 */
export function AdminScreen({
  serverScope,
  serverReports,
  serverDisputed,
  serverFaculties,
  serverDepartments,
  serverTempGrants = [],
  renderedAtMs = 0,
}: {
  serverScope: AdminScopeBannerInfo | null;
  serverReports: AdminReportQueueItem[];
  serverDisputed: DisputedNoticeItem[];
  serverFaculties: FacultyRecord[];
  serverDepartments: DepartmentRecord[];
  serverTempGrants?: AdminTempGrantRow[];
  renderedAtMs?: number;
}) {
  const { isSupabaseReady } = useAuth();
  const isPreview = !isSupabaseReady;

  const effectiveScope = isPreview ? PREVIEW_ADMIN_SCOPE : serverScope;

  const [tab, setTab] = useState<AdminTab>("queue");
  const [reports, setReports] = useState<AdminReportQueueItem[]>(
    isPreview ? SEED_PREVIEW_REPORTS : serverReports
  );
  const [disputed, setDisputed] = useState<DisputedNoticeItem[]>(
    isPreview ? SEED_PREVIEW_DISPUTED : serverDisputed
  );
  const [faculties, setFaculties] = useState<FacultyRecord[]>(
    isPreview ? loadPreviewFaculties() : serverFaculties
  );
  const [departments, setDepartments] = useState<DepartmentRecord[]>(
    isPreview ? loadPreviewDepartments() : serverDepartments
  );

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState<ReportReason>("Spam");
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Names tab state
  const [nameKind, setNameKind] = useState<"department" | "faculty">("department");
  const [renameTargetId, setRenameTargetId] = useState<string>("");
  const [renameText, setRenameText] = useState<string>("");
  const [mergeSourceId, setMergeSourceId] = useState<string>("");
  const [mergeTargetId, setMergeTargetId] = useState<string>("");

  // Temporary privilege request & active grants state (admins only)
  const [tempGrants, setTempGrants] = useState<AdminTempGrantRow[]>(serverTempGrants);
  const [reqPrivilege, setReqPrivilege] = useState<string>(TEMP_PRIVILEGE_OPTIONS[0].value);
  const [reqReason, setReqReason] = useState<string>("");
  const [resetEmail, setResetEmail] = useState<string>("");
  const [resetFeedback, setResetFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const activeTempGrants = useMemo(
    () =>
      tempGrants.filter((g) => {
        if (g.status !== "approved" || !g.expiresAt) return false;
        const exp = Date.parse(g.expiresAt);
        return Number.isFinite(exp) && exp > renderedAtMs;
      }),
    [tempGrants, renderedAtMs]
  );

  const hasActiveResetGrant = activeTempGrants.some(
    (g) => g.privilege === "send_password_reset"
  );

  const scopedReports = useMemo(
    () => (effectiveScope ? filterByAdminCampusScope(reports, effectiveScope) : []),
    [reports, effectiveScope]
  );
  const scopedFaculties = useMemo(
    () => (effectiveScope ? filterByAdminCampusScope(faculties, effectiveScope) : []),
    [faculties, effectiveScope]
  );
  const scopedDepartments = useMemo(
    () => (effectiveScope ? filterByAdminCampusScope(departments, effectiveScope) : []),
    [departments, effectiveScope]
  );

  const activeNameList = nameKind === "faculty" ? scopedFaculties : scopedDepartments;

  if (!effectiveScope) {
    return (
      <div className="px-4 py-12 text-center">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Admin access required
        </h1>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          This screen is only available to assigned campus admins and moderators.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white"
        >
          Back to feed
        </Link>
      </div>
    );
  }

  const handleResolveReport = async (
    item: AdminReportQueueItem,
    decision: "hide" | "keep"
  ) => {
    setStatusMsg(null);
    setIsBusy(true);
    try {
      if (isPreview) {
        setReports((prev) => prev.filter((r) => r.reportId !== item.reportId));
        setExpandedKey(null);
        setStatusMsg({
          kind: "ok",
          text:
            decision === "hide"
              ? `Hidden (${hideReason}) and logged to audit log (preview).`
              : "Kept item and cleared open report (preview).",
        });
        return;
      }

      const res = await resolveReportAction({
        reportId: item.reportId,
        decision,
        reason: decision === "hide" ? hideReason : undefined,
      });
      if (!res.ok) {
        setStatusMsg({ kind: "error", text: res.message });
        return;
      }
      setReports((prev) => prev.filter((r) => r.reportId !== item.reportId));
      setExpandedKey(null);
      setStatusMsg({
        kind: "ok",
        text:
          decision === "hide"
            ? `Item hidden (${hideReason}). Audit log updated.`
            : "Item kept. Audit log updated.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisputedAction = async (
    item: DisputedNoticeItem,
    decision: "hide" | "keep"
  ) => {
    setStatusMsg(null);
    setIsBusy(true);
    try {
      if (decision === "keep") {
        setDisputed((prev) => prev.filter((d) => d.postId !== item.postId));
        setExpandedKey(null);
        setStatusMsg({ kind: "ok", text: "Disputed notice dismissed from queue." });
        return;
      }

      if (isPreview) {
        setDisputed((prev) => prev.filter((d) => d.postId !== item.postId));
        setExpandedKey(null);
        setStatusMsg({
          kind: "ok",
          text: `Disputed notice hidden (${hideReason}) and logged (preview).`,
        });
        return;
      }

      const res = await hideDisputedNoticeAction({
        postId: item.postId,
        reason: hideReason,
      });
      if (!res.ok) {
        setStatusMsg({ kind: "error", text: res.message });
        return;
      }
      setDisputed((prev) => prev.filter((d) => d.postId !== item.postId));
      setExpandedKey(null);
      setStatusMsg({
        kind: "ok",
        text: `Disputed notice hidden (${hideReason}). Audit log updated.`,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!renameTargetId || renameText.trim().length < 2) {
      setStatusMsg({ kind: "error", text: "Select a record and enter a new name." });
      return;
    }

    setIsBusy(true);
    try {
      const clean = renameText.trim();
      if (isPreview) {
        if (nameKind === "faculty") {
          const updated = faculties.map((f) =>
            f.id === renameTargetId
              ? { ...f, name: clean, reviewStatus: "reviewed" as const }
              : f
          );
          setFaculties(updated);
          savePreviewFaculties(updated);
        } else {
          const updated = departments.map((d) =>
            d.id === renameTargetId
              ? { ...d, name: clean, reviewStatus: "reviewed" as const }
              : d
          );
          setDepartments(updated);
          savePreviewDepartments(updated);
        }
        setRenameText("");
        setStatusMsg({ kind: "ok", text: `Renamed to "${clean}" (preview).` });
        return;
      }

      const res = await renameNameRecordAction({
        kind: nameKind,
        id: renameTargetId,
        newName: clean,
      });
      if (!res.ok) {
        setStatusMsg({ kind: "error", text: res.message });
        return;
      }
      if (nameKind === "faculty") {
        setFaculties((prev) =>
          prev.map((f) =>
            f.id === renameTargetId ? { ...f, name: clean, reviewStatus: "reviewed" } : f
          )
        );
      } else {
        setDepartments((prev) =>
          prev.map((d) =>
            d.id === renameTargetId ? { ...d, name: clean, reviewStatus: "reviewed" } : d
          )
        );
      }
      setRenameText("");
      setStatusMsg({ kind: "ok", text: "Name updated. All linked profiles update automatically." });
    } finally {
      setIsBusy(false);
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) {
      setStatusMsg({ kind: "error", text: "Pick two different records to merge." });
      return;
    }

    setIsBusy(true);
    try {
      if (isPreview) {
        if (nameKind === "faculty") {
          const updated = faculties.filter((f) => f.id !== mergeSourceId);
          setFaculties(updated);
          savePreviewFaculties(updated);
        } else {
          const updated = departments.filter((d) => d.id !== mergeSourceId);
          setDepartments(updated);
          savePreviewDepartments(updated);
        }
        setMergeSourceId("");
        setStatusMsg({ kind: "ok", text: "Merged records and updated linked profiles (preview)." });
        return;
      }

      const res = await mergeNameRecordsAction({
        kind: nameKind,
        sourceId: mergeSourceId,
        targetId: mergeTargetId,
      });
      if (!res.ok) {
        setStatusMsg({ kind: "error", text: res.message });
        return;
      }
      if (nameKind === "faculty") {
        setFaculties((prev) => prev.filter((f) => f.id !== mergeSourceId));
      } else {
        setDepartments((prev) => prev.filter((d) => d.id !== mergeSourceId));
      }
      setMergeSourceId("");
      setStatusMsg({
        kind: "ok",
        text: `Merged cleanly (${res.profilesUpdated} linked profiles updated).`,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const totalQueueCount = scopedReports.length + disputed.length;

  return (
    <div>
      {/* Scope banner (always visible at top) */}
      <div className="bg-[var(--surface-info)] px-4 py-3 text-[12px] text-[var(--text)]">
        <p className="font-semibold">{formatAdminScopeBanner(effectiveScope)}</p>
        {isPreview ? (
          <p className="mt-1 text-[var(--text-soft)]">
            Preview mode: showing a Permsite/Ishieke admin scope. Notice the CAS
            sample report is hidden automatically because it is outside scope.
          </p>
        ) : null}
      </div>

      {/* Countdown banner for active temporary access grants */}
      {activeTempGrants.length > 0 ? (
        <div className="border-b border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] px-4 py-2.5 text-[13px] text-[var(--brand-accent-text)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">
                Active temporary access ({activeTempGrants.length})
              </p>
              <ul className="mt-0.5 space-y-0.5 text-[12px]">
                {activeTempGrants.map((g) => (
                  <li key={g.id}>
                    <strong>{PRIVILEGE_LABELS[g.privilege] ?? g.privilege}</strong> ·{" "}
                    {formatGrantExpiry(g.expiresAt, renderedAtMs)}
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setTab("request")}
              className="min-h-[36px] cursor-pointer rounded-[6px] border border-[var(--brand-accent)] bg-[var(--bg)] px-3 text-[12px] font-medium text-[var(--brand-accent-text)]"
            >
              Open actions
            </button>
          </div>
        </div>
      ) : null}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="flex border-b border-[var(--line)] px-2"
      >
        {(
          effectiveScope.role === "admin"
            ? ([
                { id: "queue", label: `Queue (${totalQueueCount})` },
                { id: "names", label: "Names" },
                { id: "request", label: "Request access" },
              ] as const)
            : ([
                { id: "queue", label: `Queue (${totalQueueCount})` },
                { id: "names", label: "Names" },
              ] as const)
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setStatusMsg(null);
              }}
              className={`relative min-h-[44px] cursor-pointer px-4 text-[15px] ${
                active
                  ? "font-semibold text-[var(--brand-accent-text)]"
                  : "text-[var(--text-soft)] hover:text-[var(--text)]"
              }`}
            >
              {t.label}
              {active ? (
                <span
                  className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--brand-accent)]"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {statusMsg ? (
        <div
          role={statusMsg.kind === "error" ? "alert" : "status"}
          className={`mx-4 mt-4 rounded-[8px] px-3 py-2 text-[15px] ${
            statusMsg.kind === "error"
              ? "bg-[var(--surface-info)] text-[var(--status-urgent)]"
              : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          }`}
        >
          {statusMsg.text}
        </div>
      ) : null}

      {tab === "queue" ? (
        totalQueueCount === 0 ? (
          <EmptyState
            title="Queue is clear"
            description="No open abuse reports or disputed notices in your assigned campuses."
          />
        ) : (
          <ul className="mt-2 divide-y divide-[var(--line)]">
            {/* Abuse reports */}
            {scopedReports.map((item) => {
              const key = `rep-${item.reportId}`;
              const expanded = expandedKey === key;
              return (
                <li key={key} className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedKey(expanded ? null : key)}
                    className="flex min-h-[44px] w-full cursor-pointer items-start justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <span className="font-semibold text-[var(--status-urgent)]">
                          Abuse report · {item.targetType}
                        </span>
                        <span className="text-[var(--text-soft)]">
                          {item.reason} · {item.reporterCount}{" "}
                          {item.reporterCount === 1 ? "report" : "reports"}
                        </span>
                        {item.isAutoHidden ? (
                          <span className="font-medium text-[var(--status-urgent)]">
                            Auto-hidden
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 truncate text-[15px] text-[var(--text)]">
                        {truncatePreview(item.previewText)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[12px] text-[var(--brand-primary)]">
                      {expanded ? "Close" : "Review"}
                    </span>
                  </button>

                  {expanded ? (
                    <div className="mt-3 space-y-3 rounded-[8px] border border-[var(--line)] p-3">
                      <p className="text-[15px] text-[var(--text)]">
                        {item.previewText ?? "(No text preview)"}
                      </p>
                      {getReportTargetHref(item) ? (
                        <Link
                          href={getReportTargetHref(item) as string}
                          className="inline-flex text-[13px] font-medium text-[var(--brand-primary)] underline"
                        >
                          Open {item.targetType}
                        </Link>
                      ) : null}
                      {item.note ? (
                        <p className="text-[12px] text-[var(--text-soft)]">
                          Reporter note: {item.note}
                        </p>
                      ) : null}

                      <div>
                        <label
                          htmlFor={`hide-reason-${item.reportId}`}
                          className="block text-[12px] font-medium text-[var(--text)]"
                        >
                          Reason if hiding
                        </label>
                        <select
                          id={`hide-reason-${item.reportId}`}
                          value={hideReason}
                          onChange={(e) => setHideReason(e.target.value as ReportReason)}
                          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                        >
                          {REPORT_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleResolveReport(item, "hide")}
                          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
                        >
                          Hide
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleResolveReport(item, "keep")}
                          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] disabled:opacity-60"
                        >
                          Keep
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}

            {/* Disputed notices (marked separately from abuse reports) */}
            {disputed.map((item) => {
              const key = `disp-${item.postId}`;
              const expanded = expandedKey === key;
              return (
                <li key={key} className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedKey(expanded ? null : key)}
                    className="flex min-h-[44px] w-full cursor-pointer items-start justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <span className="font-semibold text-[var(--status-pending)]">
                          Disputed notice
                        </span>
                        <span className="text-[var(--text-soft)]">
                          Confirm {item.confirmCount} · Dispute {item.disputeCount}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[15px] text-[var(--text)]">
                        {truncatePreview(item.body)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[12px] text-[var(--brand-primary)]">
                      {expanded ? "Close" : "Review"}
                    </span>
                  </button>

                  {expanded ? (
                    <div className="mt-3 space-y-3 rounded-[8px] border border-[var(--line)] p-3">
                      <p className="text-[15px] text-[var(--text)]">{item.body}</p>
                      <div>
                        <label
                          htmlFor={`disp-reason-${item.postId}`}
                          className="block text-[12px] font-medium text-[var(--text)]"
                        >
                          Reason if hiding
                        </label>
                        <select
                          id={`disp-reason-${item.postId}`}
                          value={hideReason}
                          onChange={(e) => setHideReason(e.target.value as ReportReason)}
                          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                        >
                          {REPORT_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDisputedAction(item, "hide")}
                          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
                        >
                          Hide
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDisputedAction(item, "keep")}
                          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] disabled:opacity-60"
                        >
                          Keep
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : tab === "request" ? (
        <div className="space-y-6 px-4 py-4">
          {/* Active granted privileges & action controls */}
          <div className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Active granted access ({activeTempGrants.length})
            </h2>
            {activeTempGrants.length === 0 ? (
              <p className="text-[13px] text-[var(--text-soft)]">
                No active temporary grants right now. Once the moderator approves a request, its countdown and action controls appear here.
              </p>
            ) : (
              <ul className="space-y-3">
                {activeTempGrants.map((g) => (
                  <li
                    key={g.id}
                    className="space-y-2 rounded-[8px] border border-[var(--brand-accent)] bg-[var(--brand-accent-tint)]/30 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <strong className="text-[var(--text)]">
                        {PRIVILEGE_LABELS[g.privilege] ?? g.privilege}
                      </strong>
                      <span className="font-medium text-[var(--brand-accent-text)]">
                        {formatGrantExpiry(g.expiresAt, renderedAtMs)}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-soft)]">
                      Reason: {g.reason}
                    </p>
                    {g.reviewNote ? (
                      <p className="text-[12px] text-[var(--text)]">
                        Moderator note: {g.reviewNote}
                      </p>
                    ) : null}

                    {g.privilege === "cross_campus_review" ? (
                      <button
                        type="button"
                        onClick={() => setTab("queue")}
                        className="min-h-[40px] cursor-pointer rounded-[8px] border border-[var(--brand-primary)] bg-[var(--bg)] px-3 text-[13px] font-medium text-[var(--brand-primary)]"
                      >
                        Go to Queue
                      </button>
                    ) : g.privilege === "bulk_name_cleanup" ? (
                      <button
                        type="button"
                        onClick={() => setTab("names")}
                        className="min-h-[40px] cursor-pointer rounded-[8px] border border-[var(--brand-primary)] bg-[var(--bg)] px-3 text-[13px] font-medium text-[var(--brand-primary)]"
                      >
                        Go to Names
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {/* Action form for active password reset grant */}
            {hasActiveResetGrant ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setStatusMsg(null);
                  setResetFeedback(null);
                  const clean = resetEmail.trim();
                  if (!clean || !clean.includes("@")) {
                    setResetFeedback({
                      kind: "error",
                      text: "Enter a valid student email address.",
                    });
                    return;
                  }
                  if (isPreview) {
                    setResetEmail("");
                    setResetFeedback({
                      kind: "ok",
                      text: "Password reset link sent (preview).",
                    });
                    return;
                  }
                  setIsSendingReset(true);
                  try {
                    const res = await sendPasswordResetLinkWithGrantAction(clean);
                    if (!res.ok) {
                      setResetFeedback({ kind: "error", text: res.message });
                      setStatusMsg({ kind: "error", text: res.message });
                      return;
                    }
                    setResetEmail("");
                    const msg = res.warning
                      ? res.warning
                      : `Password reset link sent to ${clean} and logged in the audit log.`;
                    setResetFeedback({ kind: "ok", text: msg });
                    setStatusMsg({ kind: "ok", text: msg });
                  } catch {
                    setResetFeedback({
                      kind: "error",
                      text: "Request failed — check your connection and try again.",
                    });
                  } finally {
                    setIsSendingReset(false);
                  }
                }}
                className="mt-3 space-y-2 border-t border-[var(--line)] pt-3"
              >
                <label
                  htmlFor="admin-reset-email"
                  className="block text-[13px] font-semibold text-[var(--text)]"
                >
                  Send password reset link (granted action)
                </label>
                <p className="text-[12px] text-[var(--text-soft)]">
                  Admins never set passwords directly. This emails a reset link and writes a permanent audit log entry.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="admin-reset-email"
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="student@example.com"
                    className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
                  />
                  <button
                    type="submit"
                    disabled={isSendingReset}
                    className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:opacity-60"
                  >
                    {isSendingReset ? "Sending..." : "Send reset link"}
                  </button>
                </div>
                {resetFeedback ? (
                  <p
                    role={resetFeedback.kind === "error" ? "alert" : "status"}
                    className={`rounded-[8px] px-3 py-2 text-[13px] ${
                      resetFeedback.kind === "error"
                        ? "bg-[#fdeceb] text-[var(--status-urgent)]"
                        : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                    }`}
                  >
                    {resetFeedback.text}
                  </p>
                ) : null}
              </form>
            ) : null}
          </div>

          {/* New request form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setStatusMsg(null);
              if (isPreview) {
                setReqReason("");
                setStatusMsg({ kind: "ok", text: "Temporary privilege request sent (preview)." });
                return;
              }
              setIsBusy(true);
              const res = await requestTempPrivilegeAction({
                privilege: reqPrivilege,
                reason: reqReason,
              });
              setIsBusy(false);
              if (!res.ok) {
                setStatusMsg({ kind: "error", text: res.message });
                return;
              }
              setTempGrants((prev) => [
                {
                  id: `temp-${prev.length + 1}`,
                  privilege: reqPrivilege,
                  reason: reqReason.trim(),
                  status: "pending",
                  durationHours: null,
                  expiresAt: null,
                  reviewNote: null,
                  createdAt: new Date(renderedAtMs || 0).toISOString(),
                },
                ...prev,
              ]);
              setReqReason("");
              setStatusMsg({ kind: "ok", text: "Request sent to the moderator for approval." });
            }}
            className="space-y-3 rounded-[12px] border border-[var(--line)] p-4"
          >
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Request temporary privilege
            </h2>
            <p className="text-[12px] text-[var(--text-soft)]">
              Limit: 3 requests per day and 20 per week (denied requests count). Approved access expires automatically.
            </p>
            <select
              aria-label="Privilege"
              value={reqPrivilege}
              onChange={(e) => setReqPrivilege(e.target.value)}
              className="block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
            >
              {TEMP_PRIVILEGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <textarea
              required
              rows={3}
              minLength={5}
              maxLength={500}
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Explain why you need this temporary privilege..."
              className="block w-full rounded-[8px] border border-[var(--line)] px-3 py-2 text-[15px]"
            />
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
            >
              Send request to moderator
            </button>
          </form>

          {/* Past / pending requests history */}
          {tempGrants.length > 0 ? (
            <div className="space-y-2 rounded-[12px] border border-[var(--line)] p-4">
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                My requests
              </h2>
              <ul className="divide-y divide-[var(--line)]">
                {tempGrants.map((g) => (
                  <li key={g.id} className="space-y-0.5 py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{PRIVILEGE_LABELS[g.privilege] ?? g.privilege}</strong>
                      <span className="text-[12px] font-medium capitalize text-[var(--text-soft)]">
                        {g.status}
                        {g.status === "approved" && g.expiresAt
                          ? ` · ${formatGrantExpiry(g.expiresAt, renderedAtMs)}`
                          : ""}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-soft)]">{g.reason}</p>
                    {g.reviewNote ? (
                      <p className="text-[12px] text-[var(--text)]">Note: {g.reviewNote}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6 px-4 py-4">
          <div className="flex gap-2">
            {(["department", "faculty"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setNameKind(k);
                  setRenameTargetId("");
                  setMergeSourceId("");
                  setMergeTargetId("");
                }}
                className={`min-h-[44px] flex-1 cursor-pointer rounded-[8px] border text-[15px] ${
                  nameKind === k
                    ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                    : "border-[var(--line)] text-[var(--text)]"
                }`}
              >
                {k === "department" ? "Departments" : "Faculties"}
              </button>
            ))}
          </div>

          {/* Rename form */}
          <form onSubmit={handleRename} className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Rename {nameKind}
            </h2>
            <p className="text-[12px] text-[var(--text-soft)]">
              Everyone linked to this record updates automatically.
            </p>
            <select
              value={renameTargetId}
              onChange={(e) => setRenameTargetId(e.target.value)}
              className="block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
            >
              <option value="">Pick a {nameKind}</option>
              {activeNameList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.campusId}) — {r.reviewStatus}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              placeholder={`New ${nameKind} name`}
              maxLength={120}
              className="block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
            />
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
            >
              Rename
            </button>
          </form>

          {/* Merge form */}
          <form onSubmit={handleMerge} className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Merge duplicate {nameKind}s
            </h2>
            <p className="text-[12px] text-[var(--text-soft)]">
              Moves all linked profiles from the duplicate into the main record.
            </p>
            <div>
              <label htmlFor="merge-src" className="block text-[12px] text-[var(--text-soft)]">
                Duplicate (merge from)
              </label>
              <select
                id="merge-src"
                value={mergeSourceId}
                onChange={(e) => setMergeSourceId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
              >
                <option value="">Select duplicate</option>
                {activeNameList.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.campusId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="merge-tgt" className="block text-[12px] text-[var(--text-soft)]">
                Keep (merge into)
              </label>
              <select
                id="merge-tgt"
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
              >
                <option value="">Select target</option>
                {activeNameList
                  .filter((r) => r.id !== mergeSourceId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.campusId})
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
            >
              Merge records
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
