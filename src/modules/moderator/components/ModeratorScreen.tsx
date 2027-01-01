"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import { io } from "next/cache";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { moderatorViewAnonymousAuthorAction } from "@/modules/complaints/complaints-actions";
import { ComplaintsModerationPanel } from "@/modules/complaints/components/ComplaintsModerationPanel";
import type {
  AnonymousAuthorLookupResult,
  ComplaintModerationRecord,
} from "@/modules/complaints/types";
import type { TempGrantDurationHours } from "@/modules/core/types";
import { resolveReportAction } from "@/modules/admin/admin-actions";
import {
  SEED_PREVIEW_FARE_COMPLAINTS,
  SEED_PREVIEW_GENERAL_COMPLAINTS,
  SEED_PREVIEW_REPORT_GROUPS,
} from "@/modules/admin/preview-store";
import { ReportQueueList } from "@/modules/reports/components/ReportQueueList";
import type { ModerationReportGroup, ReportReason } from "@/modules/reports/types";
import { ModeratorYarnPanel } from "@/modules/messages/components/ModeratorYarnPanel";
import { SEED_PREVIEW_REPORTED_YARN } from "@/modules/messages/preview-store";
import type { ReportedYarnThreadRow } from "@/modules/messages/types";
import type { FareComplaintModerationRecord } from "@/modules/transport/types";
import {
  loadAuditLogPageAction,
  lookupUserByEmailAction,
  previewRollbackAction,
  purgeOldContentAction,
  removeAdminAction,
  reviewTempGrantAction,
  rollbackAdminSinceAction,
  setAdminFrozenAction,
  setAdminScopeAction,
  toggleModuleAction,
  undoAuditAction,
  viewPrivateContactAction,
} from "../moderator-actions";
import {
  canUndoAuditRow,
  collectUndoneLogIds,
  formatAdminStatusLabel,
  formatDurationLabel,
  formatRequestLimitLabel,
  formatRollbackSummary,
  isAtRequestLimit,
  parseModuleSettingsJson,
} from "../moderator-utils";
import {
  SEED_PREVIEW_ADMINS,
  SEED_PREVIEW_AUDIT,
  SEED_PREVIEW_GRANTS,
  SEED_PREVIEW_MODULES,
} from "../preview-store";
import {
  AUDIT_PAGE_SIZE,
  type EscalatedComplaintRow,
  type ModeratorAdminRow,
  type ModeratorAuditRow,
  type ModeratorModuleRow,
  type ModeratorTempGrantRow,
  type PrivateLookupResult,
  type PurgePreviewCounts,
  type RollbackPreviewCounts,
} from "../types";

type ModTab = "reports" | "complaints" | "modules" | "admins" | "grants" | "audit" | "safety";

const ASSIGNABLE_MODULES = [
  "profiles",
  "feed",
  "comments",
  "reports",
  "transport",
  "places",
  "complaints",
  "follow",
] as const;

const TABS: { id: ModTab; label: string }[] = [
  { id: "reports", label: "Reports" },
  { id: "complaints", label: "Complaints" },
  { id: "modules", label: "Modules" },
  { id: "admins", label: "Admins" },
  { id: "grants", label: "Temp access" },
  { id: "audit", label: "Audit log" },
  { id: "safety", label: "Lookup & purge" },
];

function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getDefaultSinceDate(): string {
  return "2026-12-01";
}

/**
 * Step 8 Moderator governance console (moderator-only; never visible to admins).
 * - Modules tab: on/off switches & JSON settings (Messages stays OFF).
 * - Admins tab: add/edit scope, limits, Freeze (confirm), Roll back since date (preview + confirm).
 * - Temp access tab: approve (1h / 24h / 7d), deny, revoke; limit-reached alerts.
 * - Audit log tab: filter by admin/campus/date, 15 per page + "Load 15 more", single-action Undo.
 * - Lookup & purge tab: logged email/matric lookup + 30-day permanent purge (type PURGE).
 */
export function ModeratorScreen({
  isModerator,
  renderedAtMs,
  serverModules,
  serverAdmins,
  serverGrants,
  serverAudit,
  serverEscalatedComplaints,
  serverFareComplaints = [],
  serverGeneralComplaints = [],
  serverReportedYarns = [],
  serverReports,
  serverPurgePreview,
}: {
  isModerator: boolean;
  renderedAtMs: number;
  serverModules: ModeratorModuleRow[];
  serverAdmins: ModeratorAdminRow[];
  serverGrants: ModeratorTempGrantRow[];
  serverAudit: ModeratorAuditRow[];
  serverEscalatedComplaints: EscalatedComplaintRow[];
  serverFareComplaints?: FareComplaintModerationRecord[];
  serverGeneralComplaints?: ComplaintModerationRecord[];
  serverReportedYarns?: ReportedYarnThreadRow[];
  serverReports: ModerationReportGroup[];
  serverPurgePreview: PurgePreviewCounts;
}) {
  use(io());
  const { isSupabaseReady } = useAuth();
  const isPreview = !isSupabaseReady;

  const [activeTab, setActiveTab] = useState<ModTab>("reports");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [reports, setReports] = useState<ModerationReportGroup[]>(
    isPreview ? SEED_PREVIEW_REPORT_GROUPS : serverReports
  );
  const [fareComplaints, setFareComplaints] = useState<FareComplaintModerationRecord[]>(
    isPreview ? SEED_PREVIEW_FARE_COMPLAINTS : serverFareComplaints
  );
  const [generalComplaints, setGeneralComplaints] = useState<ComplaintModerationRecord[]>(
    isPreview ? SEED_PREVIEW_GENERAL_COMPLAINTS : serverGeneralComplaints
  );
  const [reportedYarns, setReportedYarns] = useState<ReportedYarnThreadRow[]>(
    isPreview ? SEED_PREVIEW_REPORTED_YARN : serverReportedYarns
  );
  const hiddenComplaintsCount =
    fareComplaints.filter((c) => Boolean(c.removedAt)).length +
    generalComplaints.filter((c) => Boolean(c.removedAt)).length;

  // State hydrated from server (or sample data in offline preview mode)
  const [modules, setModules] = useState<ModeratorModuleRow[]>(
    isPreview ? SEED_PREVIEW_MODULES : serverModules
  );
  const [editingModuleId, setEditingModuleId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState("{}");

  const [admins, setAdmins] = useState<ModeratorAdminRow[]>(
    isPreview ? SEED_PREVIEW_ADMINS : serverAdmins
  );
  const [selectedAdminId, setSelectedAdminId] = useState<string | null>(null);
  const [freezeConfirmAdmin, setFreezeConfirmAdmin] = useState<ModeratorAdminRow | null>(null);
  const [rollbackDate, setRollbackDate] = useState(getDefaultSinceDate());
  const [rollbackPreview, setRollbackPreview] = useState<RollbackPreviewCounts | null>(null);

  // Add/edit admin form
  const [lookupEmail, setLookupEmail] = useState("");
  const [editUserId, setEditUserId] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editCampuses, setEditCampuses] = useState<string[]>([]);
  const [editModules, setEditModules] = useState<string[]>(["feed", "reports"]);
  const [editExpiry, setEditExpiry] = useState("");
  const [editDailyLimit, setEditDailyLimit] = useState("3");
  const [editWeeklyLimit, setEditWeeklyLimit] = useState("20");

  // Temp grants
  const [grants, setGrants] = useState<ModeratorTempGrantRow[]>(
    isPreview ? SEED_PREVIEW_GRANTS : serverGrants
  );
  const [durationChoice, setDurationChoice] = useState<Record<string, TempGrantDurationHours>>({});

  // Audit log (15 at a time)
  const [auditRows, setAuditRows] = useState<ModeratorAuditRow[]>(
    isPreview ? SEED_PREVIEW_AUDIT : serverAudit
  );
  const [auditActorFilter, setAuditActorFilter] = useState("");
  const [auditCampusFilter, setAuditCampusFilter] = useState("");
  const [auditSinceFilter, setAuditSinceFilter] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [sessionUndoneIds, setSessionUndoneIds] = useState<string[]>([]);
  const undoneLogIds = useMemo(() => {
    const ids = collectUndoneLogIds(auditRows);
    for (const id of sessionUndoneIds) ids.add(id);
    return ids;
  }, [auditRows, sessionUndoneIds]);
  const auditTotalCount = auditRows[0]?.totalCount ?? auditRows.length;
  const auditHasMore = auditRows.length < auditTotalCount;

  // Private lookup & purge
  const [privateUserId, setPrivateUserId] = useState("");
  const [privateReason, setPrivateReason] = useState("");
  const [privateResult, setPrivateResult] = useState<PrivateLookupResult | null>(null);
  const [anonComplaintId, setAnonComplaintId] = useState("");
  const [anonReason, setAnonReason] = useState("");
  const [anonResult, setAnonResult] = useState<AnonymousAuthorLookupResult | null>(null);
  const [purgePreview, setPurgePreview] = useState<PurgePreviewCounts>(serverPurgePreview);
  const [purgeConfirmText, setPurgeConfirmText] = useState("");

  const limitAlertCount = useMemo(
    () => admins.filter((a) => a.role === "admin" && isAtRequestLimit(a)).length,
    [admins]
  );

  const selectedAdmin = useMemo(
    () => admins.find((a) => a.userId === selectedAdminId) ?? null,
    [admins, selectedAdminId]
  );

  if (!isPreview && !isModerator) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Moderator access required"
          description="Only moderator accounts can open this console. Admins and students cannot see or use these controls."
          action={
            <Link
              href="/me"
              className="inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              Back to Me
            </Link>
          }
        />
      </div>
    );
  }

  const showOk = (text: string) => setFeedback({ kind: "ok", text });
  const showError = (text: string) => setFeedback({ kind: "error", text });

  // -- Reports queue handler --
  const handleResolveReport = async (
    item: ModerationReportGroup,
    decision: "hide" | "keep",
    reason: ReportReason
  ) => {
    setFeedback(null);
    if (isPreview) {
      setReports((prev) =>
        prev.filter(
          (r) => !(r.targetType === item.targetType && r.targetId === item.targetId)
        )
      );
      showOk(
        decision === "hide"
          ? `Hidden (${reason}) and logged to audit log (preview).`
          : "Kept item and cleared open reports (preview)."
      );
      return;
    }

    setBusyId(`rep-${item.targetType}-${item.targetId}`);
    const res = await resolveReportAction({
      reportId: item.latestReportId,
      decision,
      reason: decision === "hide" ? reason : undefined,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setReports((prev) =>
      prev.filter(
        (r) => !(r.targetType === item.targetType && r.targetId === item.targetId)
      )
    );
    showOk(
      decision === "hide"
        ? `Item hidden (${reason}). Logged in audit log.`
        : "Item kept. Open reports cleared and logged."
    );
  };

  // -- Modules handlers --
  const handleToggleModule = async (mod: ModeratorModuleRow) => {
    setFeedback(null);
    const nextEnabled = !mod.isEnabled;
    if (isPreview) {
      setModules((prev) =>
        prev.map((m) => (m.id === mod.id ? { ...m, isEnabled: nextEnabled } : m))
      );
      showOk(`${mod.label} switched ${nextEnabled ? "ON" : "OFF"} (preview).`);
      return;
    }

    setBusyId(`mod-${mod.id}`);
    const res = await toggleModuleAction({ moduleId: mod.id, isEnabled: nextEnabled });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setModules((prev) =>
      prev.map((m) => (m.id === mod.id ? { ...m, isEnabled: nextEnabled } : m))
    );
    showOk(`${mod.label} switched ${nextEnabled ? "ON" : "OFF"}. Logged in audit log.`);
  };

  const handleSaveModuleSettings = async (mod: ModeratorModuleRow) => {
    setFeedback(null);
    const parsed = parseModuleSettingsJson(settingsDraft);
    if (!parsed.ok) return showError(parsed.message);

    if (isPreview) {
      setModules((prev) =>
        prev.map((m) => (m.id === mod.id ? { ...m, settings: parsed.value } : m))
      );
      setEditingModuleId(null);
      showOk(`Saved ${mod.label} settings (preview).`);
      return;
    }

    setBusyId(`mod-set-${mod.id}`);
    const res = await toggleModuleAction({
      moduleId: mod.id,
      isEnabled: mod.isEnabled,
      settingsJson: settingsDraft,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setModules((prev) =>
      prev.map((m) => (m.id === mod.id ? { ...m, settings: parsed.value } : m))
    );
    setEditingModuleId(null);
    showOk(`Saved ${mod.label} settings.`);
  };

  // -- Admins handlers --
  const handleLookupAdminEmail = async () => {
    setFeedback(null);
    if (isPreview) {
      setEditUserId("preview-new-admin");
      setEditDisplayName(lookupEmail || "New Preview Admin");
      showOk("Preview mode: sample user selected.");
      return;
    }

    setBusyId("lookup-email");
    const res = await lookupUserByEmailAction(lookupEmail);
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setEditUserId(res.user.userId);
    setEditDisplayName(`${res.user.displayName} (${res.user.currentRole})`);
    showOk(`Found ${res.user.displayName}. Choose campuses & modules below.`);
  };

  const populateAdminForm = (admin: ModeratorAdminRow) => {
    setSelectedAdminId(admin.userId);
    setRollbackPreview(null);
    if (admin.role === "admin") {
      setEditUserId(admin.userId);
      setEditDisplayName(admin.displayName);
      setEditCampuses(admin.campuses);
      setEditModules(admin.modules);
      setEditExpiry(admin.expiresAt ? admin.expiresAt.slice(0, 10) : "");
      setEditDailyLimit(String(admin.dailyRequestLimit));
      setEditWeeklyLimit(String(admin.weeklyRequestLimit));
    }
  };

  const toggleChip = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const handleSaveAdminScope = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!editUserId.trim()) return showError("Find a user by email or select an admin first.");
    const dailyLimit = Number(editDailyLimit) || 3;
    const weeklyLimit = Number(editWeeklyLimit) || 20;
    const expiresAtIso = editExpiry ? `${editExpiry}T23:59:59Z` : null;

    if (isPreview) {
      setAdmins((prev) => {
        const exists = prev.some((a) => a.userId === editUserId);
        const updated: ModeratorAdminRow = {
          userId: editUserId,
          displayName: editDisplayName || "Admin",
          role: "admin",
          campuses: editCampuses,
          modules: editModules,
          expiresAt: expiresAtIso,
          isFrozen: false,
          frozenAt: null,
          dailyRequestLimit: dailyLimit,
          weeklyRequestLimit: weeklyLimit,
          requestsLast24h: 0,
          requestsLast7d: 0,
          lastActiveAt: null,
        };
        return exists ? prev.map((a) => (a.userId === editUserId ? { ...a, ...updated } : a)) : [...prev, updated];
      });
      showOk("Admin scope saved (preview).");
      return;
    }

    setBusyId("save-admin");
    const res = await setAdminScopeAction({
      userId: editUserId,
      campuses: editCampuses,
      modules: editModules,
      expiresAt: expiresAtIso,
      dailyLimit,
      weeklyLimit,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    showOk("Admin scope saved and logged. Reload to refresh server counts.");
  };

  const handleConfirmFreeze = async () => {
    if (!freezeConfirmAdmin) return;
    const target = freezeConfirmAdmin;
    const nextFrozen = !target.isFrozen;
    setFreezeConfirmAdmin(null);
    setFeedback(null);

    if (isPreview) {
      setAdmins((prev) =>
        prev.map((a) => (a.userId === target.userId ? { ...a, isFrozen: nextFrozen } : a))
      );
      showOk(`${target.displayName} ${nextFrozen ? "frozen" : "unfrozen"} (preview).`);
      return;
    }

    setBusyId(`freeze-${target.userId}`);
    const res = await setAdminFrozenAction({
      userId: target.userId,
      isFrozen: nextFrozen,
      reason: nextFrozen ? "Frozen from Moderator console" : "Unfrozen from Moderator console",
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setAdmins((prev) =>
      prev.map((a) => (a.userId === target.userId ? { ...a, isFrozen: nextFrozen } : a))
    );
    showOk(`${target.displayName} ${nextFrozen ? "frozen immediately" : "unfrozen"}.`);
  };

  const handleRemoveAdmin = async (admin: ModeratorAdminRow) => {
    setFeedback(null);
    if (isPreview) {
      setAdmins((prev) => prev.filter((a) => a.userId !== admin.userId));
      setSelectedAdminId(null);
      showOk(`${admin.displayName} removed from admin role (preview).`);
      return;
    }

    setBusyId(`remove-${admin.userId}`);
    const res = await removeAdminAction({ userId: admin.userId, reason: "Removed from Moderator console" });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setAdmins((prev) => prev.filter((a) => a.userId !== admin.userId));
    setSelectedAdminId(null);
    showOk(`${admin.displayName} returned to student role.`);
  };

  const handlePreviewRollback = async () => {
    if (!selectedAdmin) return;
    setFeedback(null);
    const sinceIso = `${rollbackDate}T00:00:00Z`;
    if (isPreview) {
      setRollbackPreview({
        posts: 1,
        comments: 0,
        fareComplaints: 0,
        places: 0,
        complaints: 0,
        nameEdits: 0,
        total: 1,
      });
      return;
    }

    setBusyId("preview-rollback");
    const res = await previewRollbackAction({ adminId: selectedAdmin.userId, sinceIso });
    setBusyId(null);
    if (!res.ok) return showError(res.message);
    setRollbackPreview(res.counts);
  };

  const handleExecuteRollback = async () => {
    if (!selectedAdmin || !rollbackPreview || rollbackPreview.total === 0) return;
    setFeedback(null);
    const sinceIso = `${rollbackDate}T00:00:00Z`;
    if (isPreview) {
      setRollbackPreview(null);
      showOk(`Rolled back ${rollbackPreview.total} action(s) (preview).`);
      return;
    }

    setBusyId("exec-rollback");
    const res = await rollbackAdminSinceAction({
      adminId: selectedAdmin.userId,
      sinceIso,
      reason: `Moderator rollback since ${rollbackDate}`,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setRollbackPreview(null);
    showOk(`Rolled back ${res.undoneCount} action(s). New undo entries recorded in the audit log.`);
  };

  // -- Temp grants handlers --
  const handleReviewGrant = async (
    grant: ModeratorTempGrantRow,
    decision: "approved" | "denied" | "revoked"
  ) => {
    setFeedback(null);
    const hours = durationChoice[grant.grantId] ?? 24;
    if (isPreview) {
      setGrants((prev) =>
        prev.map((g) =>
          g.grantId === grant.grantId
            ? { ...g, status: decision, durationHours: decision === "approved" ? hours : g.durationHours }
            : g
        )
      );
      showOk(`Request ${decision} (preview).`);
      return;
    }

    setBusyId(`grant-${grant.grantId}`);
    const res = await reviewTempGrantAction({
      grantId: grant.grantId,
      decision,
      durationHours: decision === "approved" ? hours : undefined,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setGrants((prev) =>
      prev.map((g) =>
        g.grantId === grant.grantId
          ? { ...g, status: decision, durationHours: decision === "approved" ? hours : g.durationHours }
          : g
      )
    );
    showOk(`Temporary privilege request marked ${decision}.`);
  };

  // -- Audit log handlers --
  const refreshAuditLog = async (offset: number, append: boolean) => {
    setFeedback(null);
    if (isPreview) {
      showOk("Preview mode displays sample audit entries.");
      return;
    }

    setAuditLoading(true);
    const res = await loadAuditLogPageAction({
      offset,
      actorId: auditActorFilter || null,
      campusId: auditCampusFilter || null,
      since: auditSinceFilter || null,
    });
    setAuditLoading(false);
    if (!res.ok) return showError(res.message);

    setAuditRows((prev) => (append ? [...prev, ...res.rows] : res.rows));
  };

  const handleUndoSingle = async (row: ModeratorAuditRow) => {
    setFeedback(null);
    if (isPreview) {
      setSessionUndoneIds((prev) => (prev.includes(row.logId) ? prev : [...prev, row.logId]));
      showOk(`Undid ${row.action} (preview).`);
      return;
    }

    setBusyId(`undo-${row.logId}`);
    const res = await undoAuditAction({ logId: row.logId });
    setBusyId(null);
    if (!res.ok) {
      if (res.message.toLowerCase().includes("already been undone")) {
        setSessionUndoneIds((prev) => (prev.includes(row.logId) ? prev : [...prev, row.logId]));
      }
      return showError(res.message);
    }

    setSessionUndoneIds((prev) => (prev.includes(row.logId) ? prev : [...prev, row.logId]));
    showOk(`Undid ${row.action}. A new undo entry was appended to the audit log.`);
    await refreshAuditLog(0, false);
  };

  // -- Private lookup & 30-day purge handlers --
  const handlePrivateLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setPrivateResult(null);

    if (isPreview) {
      setPrivateResult({
        userId: privateUserId || "preview-user",
        email: "preview@example.edu",
        matricNumber: "EBSU/2024/0000",
      });
      showOk("Preview lookup shown (every real view is permanently logged).");
      return;
    }

    setBusyId("private-lookup");
    const res = await viewPrivateContactAction({
      targetUserId: privateUserId,
      reason: privateReason,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setPrivateResult(res.data);
    showOk("Private details displayed. This view has been logged in the audit log.");
  };

  const handleAnonLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setAnonResult(null);

    if (isPreview) {
      setAnonResult({
        complaintId: anonComplaintId || "preview-cmp-1",
        authorId: "preview-user-1",
        displayName: "Preview Student",
        email: "preview@example.edu",
        isAnonymous: true,
      });
      showOk("Preview lookup shown (every real view is permanently logged).");
      return;
    }

    setBusyId("anon-lookup");
    const res = await moderatorViewAnonymousAuthorAction({
      complaintId: anonComplaintId,
      reason: anonReason,
    });
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setAnonResult(res.data);
    showOk("Complaint author shown. This view has been logged in the audit log.");
  };

  const handlePurge = async () => {
    setFeedback(null);
    if (isPreview) {
      setPurgeConfirmText("");
      showOk("Preview mode: purge simulated.");
      return;
    }

    setBusyId("purge");
    const res = await purgeOldContentAction(purgeConfirmText);
    setBusyId(null);
    if (!res.ok) return showError(res.message);

    setPurgePreview({
      posts: 0,
      comments: 0,
      fareComplaints: 0,
      places: 0,
      reviews: 0,
      complaints: 0,
    });
    setPurgeConfirmText("");
    showOk(
      `Purged ${res.counts.posts} posts, ${res.counts.comments} comments, ${res.counts.fareComplaints} fare complaints, ${res.counts.places} places, ${res.counts.reviews} reviews, and ${res.counts.complaints} complaints older than 30 days.`
    );
  };

  return (
    <div className="pb-10">
      {/* Header banner */}
      <div className="border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--text)]">
              Moderator console
            </h1>
            <p className="text-[12px] text-[var(--text-soft)]">
              Full governance · admins never see these controls.
              {admins.filter((a) => a.role === "moderator").length < 2
                ? " · Add a second moderator account before launch to prevent lockout."
                : ""}
            </p>
          </div>
          <span className="rounded-[6px] bg-[var(--surface-info)] px-2.5 py-1 text-[12px] font-medium text-[var(--brand-primary)]">
            {isPreview ? "Preview mode" : "2FA recommended"}
          </span>
        </div>

        {limitAlertCount > 0 ? (
          <p className="mt-2 rounded-[8px] border border-[var(--status-pending)]/40 bg-[var(--surface-info)] px-3 py-2 text-[12px] font-medium text-[var(--status-pending)]">
            {limitAlertCount} {limitAlertCount === 1 ? "admin has" : "admins have"} reached a temporary privilege request limit.
          </p>
        ) : null}
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Moderator sections"
        className="flex overflow-x-auto border-b border-[var(--line)] px-2 md:px-4"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              className={`relative min-h-[44px] shrink-0 cursor-pointer px-3 text-[15px] transition-colors ${
                isActive
                  ? "font-semibold text-[var(--brand-accent-text)]"
                  : "text-[var(--text-soft)] hover:text-[var(--text)]"
              }`}
            >
              {tab.id === "reports"
                ? `Reports (${reports.length})`
                : tab.id === "complaints" && hiddenComplaintsCount > 0
                ? `Complaints (${hiddenComplaintsCount} hidden)`
                : tab.label}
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

      {/* Status feedback */}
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

      <div className="px-4 py-4 md:px-6">
        {/* ================= REPORTS TAB ================= */}
        {activeTab === "reports" ? (
          reports.length === 0 ? (
            <EmptyState
              title="No open reports"
              description="All reported posts, comments, places, reviews, and complaints have been reviewed."
            />
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-[var(--line)]">
              <div className="border-b border-[var(--line)] bg-[var(--surface-info)] px-4 py-2.5 text-[12px] text-[var(--text-soft)]">
                Reports are grouped by item so duplicate queue cards are avoided. Individual reports stay preserved inside each card, and reporting never auto-hides content.
              </div>
              <ReportQueueList
                items={reports}
                isBusy={busyId !== null && busyId.startsWith("rep-")}
                onResolve={handleResolveReport}
              />
            </div>
          )
        ) : null}

        {/* ================= COMPLAINTS TAB ================= */}
        {activeTab === "complaints" ? (
          <ComplaintsModerationPanel
            actorRole="moderator"
            isPreview={isPreview}
            fareComplaints={fareComplaints}
            generalComplaints={generalComplaints}
            onFareComplaintsChange={setFareComplaints}
            onGeneralComplaintsChange={setGeneralComplaints}
            onOpenAuditLog={() => {
              setActiveTab("audit");
              setFeedback(null);
              if (!isPreview) {
                void refreshAuditLog(0, false);
              }
            }}
          />
        ) : null}

        {/* ================= MODULES TAB ================= */}
        {activeTab === "modules" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {modules.map((mod) => (
              <div
                key={mod.id}
                className="rounded-[10px] border border-[var(--line)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-[var(--text)]">
                        {mod.label}
                      </h2>
                      <span
                        className={`text-[12px] font-medium ${
                          mod.isEnabled
                            ? "text-[var(--status-verified)]"
                            : "text-[var(--text-soft)]"
                        }`}
                      >
                        {mod.isEnabled ? "ON" : "OFF"}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                      {mod.description}
                    </p>
                    <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                      Slot: <code>{mod.permissionSlot}</code>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === `mod-${mod.id}` || mod.id === "core" || mod.id === "moderator"}
                    onClick={() => handleToggleModule(mod)}
                    className={`min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border px-3 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                      mod.isEnabled
                        ? "border-[var(--line)] text-[var(--text)] hover:bg-[var(--surface-info)]"
                        : "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                    }`}
                  >
                    {mod.isEnabled ? "Switch OFF" : "Switch ON"}
                  </button>
                </div>

                <div className="mt-3">
                  {editingModuleId === mod.id ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={settingsDraft}
                        onChange={(e) => setSettingsDraft(e.target.value)}
                        aria-label={`${mod.label} settings JSON`}
                        className="block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] p-2 font-mono text-[12px]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveModuleSettings(mod)}
                          className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-3 text-[13px] font-medium text-white"
                        >
                          Save settings
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingModuleId(null)}
                          className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-3 text-[13px] text-[var(--text-soft)]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingModuleId(mod.id);
                        setSettingsDraft(JSON.stringify(mod.settings ?? {}, null, 2));
                      }}
                      className="min-h-[44px] cursor-pointer text-[13px] font-medium text-[var(--brand-primary)] underline"
                    >
                      Settings
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* ================= ADMINS TAB ================= */}
        {activeTab === "admins" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {admins.map((admin) => {
                const status = formatAdminStatusLabel(admin, renderedAtMs);
                const atLimit = admin.role === "admin" && isAtRequestLimit(admin);
                return (
                  <div
                    key={admin.userId}
                    className={`rounded-[10px] border p-4 ${
                      selectedAdminId === admin.userId
                        ? "border-[var(--brand-primary)] bg-[var(--surface-info)]/30"
                        : "border-[var(--line)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-[15px] font-semibold text-[var(--text)]">
                          {admin.displayName}
                        </h2>
                        <p className="text-[12px] text-[var(--text-soft)]">
                          {status}
                          {admin.role === "admin"
                            ? ` · ${admin.campuses.join(", ") || "no campus"}`
                            : " · all campuses & modules"}
                        </p>
                      </div>
                      {admin.role === "admin" ? (
                        <button
                          type="button"
                          onClick={() => populateAdminForm(admin)}
                          className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-3 text-[13px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
                        >
                          Manage
                        </button>
                      ) : null}
                    </div>

                    {admin.role === "admin" ? (
                      <div className="mt-2 space-y-1 text-[12px] text-[var(--text-soft)]">
                        <p>Modules: {admin.modules.join(", ") || "none"}</p>
                        <p className={atLimit ? "font-medium text-[var(--status-pending)]" : ""}>
                          Temp requests: {formatRequestLimitLabel(admin)}
                          {atLimit ? " (at limit)" : ""}
                        </p>
                        {admin.expiresAt ? (
                          <p>Role expires: {formatDateTime(admin.expiresAt)}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Selected admin detail: Freeze & Roll back */}
            {selectedAdmin && selectedAdmin.role === "admin" ? (
              <div className="space-y-4 rounded-[10px] border border-[var(--line)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-[15px] font-semibold text-[var(--text)]">
                    Controls for {selectedAdmin.displayName}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setFreezeConfirmAdmin(selectedAdmin)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--status-urgent)] px-3 text-[13px] font-medium text-[var(--status-urgent)] hover:bg-[var(--surface-urgent)]"
                    >
                      {selectedAdmin.isFrozen ? "Unfreeze admin" : "Freeze admin"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveAdmin(selectedAdmin)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-3 text-[13px] text-[var(--text-soft)] hover:bg-[var(--surface-info)]"
                    >
                      Remove admin role
                    </button>
                  </div>
                </div>

                <div className="border-t border-[var(--line)] pt-4">
                  <h4 className="text-[14px] font-medium text-[var(--text)]">
                    Roll back actions since…
                  </h4>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor="rollback-date" className="block text-[12px] text-[var(--text-soft)]">
                        Start date (UTC)
                      </label>
                      <input
                        id="rollback-date"
                        type="date"
                        value={rollbackDate}
                        onChange={(e) => {
                          setRollbackDate(e.target.value);
                          setRollbackPreview(null);
                        }}
                        className="mt-1 min-h-[44px] rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handlePreviewRollback}
                      disabled={busyId === "preview-rollback"}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
                    >
                      Preview affected
                    </button>
                  </div>

                  {rollbackPreview ? (
                    <div className="mt-3 rounded-[8px] bg-[var(--surface-info)] p-3 text-[13px]">
                      <p className="font-medium text-[var(--text)]">
                        {formatRollbackSummary(rollbackPreview)}
                      </p>
                      {rollbackPreview.total > 0 ? (
                        <button
                          type="button"
                          onClick={handleExecuteRollback}
                          disabled={busyId === "exec-rollback"}
                          className="mt-2 min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white"
                        >
                          Confirm rollback
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Add / update admin form */}
            <form onSubmit={handleSaveAdminScope} className="space-y-4 rounded-[10px] border border-[var(--line)] p-4">
              <h3 className="text-[15px] font-semibold text-[var(--text)]">
                Add or edit admin
              </h3>

              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  placeholder="Account email to look up"
                  className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
                />
                <button
                  type="button"
                  onClick={handleLookupAdminEmail}
                  disabled={busyId === "lookup-email"}
                  className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium hover:bg-[var(--surface-info)]"
                >
                  Find user
                </button>
              </div>

              {editUserId ? (
                <p className="text-[12px] text-[var(--text-soft)]">
                  Selected: <strong>{editDisplayName}</strong> ({editUserId})
                </p>
              ) : null}

              <div>
                <p className="text-[12px] font-medium text-[var(--text)]">Campuses</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {CAMPUSES.map((c) => {
                    const checked = editCampuses.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleChip(editCampuses, c.id, setEditCampuses)}
                        className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                          checked
                            ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                            : "border-[var(--line)] text-[var(--text-soft)]"
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[12px] font-medium text-[var(--text)]">Modules</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {ASSIGNABLE_MODULES.map((m) => {
                    const checked = editModules.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleChip(editModules, m, setEditModules)}
                        className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                          checked
                            ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                            : "border-[var(--line)] text-[var(--text-soft)]"
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="admin-expiry" className="block text-[12px] font-medium">
                    Optional expiry
                  </label>
                  <input
                    id="admin-expiry"
                    type="date"
                    value={editExpiry}
                    onChange={(e) => setEditExpiry(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                  />
                </div>
                <div>
                  <label htmlFor="admin-daily" className="block text-[12px] font-medium">
                    Daily request limit
                  </label>
                  <input
                    id="admin-daily"
                    type="number"
                    min={1}
                    max={50}
                    value={editDailyLimit}
                    onChange={(e) => setEditDailyLimit(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                  />
                </div>
                <div>
                  <label htmlFor="admin-weekly" className="block text-[12px] font-medium">
                    Weekly request limit
                  </label>
                  <input
                    id="admin-weekly"
                    type="number"
                    min={1}
                    max={200}
                    value={editWeeklyLimit}
                    onChange={(e) => setEditWeeklyLimit(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busyId === "save-admin"}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-5 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
              >
                Save admin scope
              </button>
            </form>
          </div>
        ) : null}

        {/* ================= TEMP ACCESS TAB ================= */}
        {activeTab === "grants" ? (
          grants.length === 0 ? (
            <EmptyState
              title="No temporary access requests"
              description="Requests from admins appear here. Denied requests count toward daily (3) and weekly (20) limits."
            />
          ) : (
            <div className="space-y-3">
              {grants.map((g) => (
                <div key={g.grantId} className="rounded-[10px] border border-[var(--line)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[15px] font-semibold text-[var(--text)]">
                        {g.adminName} · <code>{g.privilege}</code>
                      </p>
                      <p className="mt-0.5 text-[13px] text-[var(--text)]">{g.reason}</p>
                      <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                        Status: <strong>{g.status}</strong> · Duration: {formatDurationLabel(g.durationHours)} · Requests: {g.requestsLast24h}/{g.dailyLimit} today, {g.requestsLast7d}/{g.weeklyLimit} week
                      </p>
                    </div>
                  </div>

                  {g.status === "pending" ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Grant duration"
                        value={durationChoice[g.grantId] ?? 24}
                        onChange={(e) =>
                          setDurationChoice((prev) => ({
                            ...prev,
                            [g.grantId]: Number(e.target.value) as TempGrantDurationHours,
                          }))
                        }
                        className="min-h-[44px] rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                      >
                        <option value={1}>1 hour</option>
                        <option value={24}>24 hours</option>
                        <option value={168}>7 days</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleReviewGrant(g, "approved")}
                        disabled={busyId === `grant-${g.grantId}`}
                        className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewGrant(g, "denied")}
                        disabled={busyId === `grant-${g.grantId}`}
                        className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-4 text-[14px] text-[var(--text-soft)]"
                      >
                        Deny
                      </button>
                    </div>
                  ) : g.status === "approved" ? (
                    <button
                      type="button"
                      onClick={() => handleReviewGrant(g, "revoked")}
                      disabled={busyId === `grant-${g.grantId}`}
                      className="mt-3 min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--status-urgent)] px-4 text-[14px] text-[var(--status-urgent)]"
                    >
                      Revoke grant
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )
        ) : null}

        {/* ================= AUDIT LOG TAB ================= */}
        {activeTab === "audit" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                aria-label="Filter by admin"
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
                className="min-h-[44px] rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              >
                <option value="">All admins</option>
                {admins.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.displayName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by campus"
                value={auditCampusFilter}
                onChange={(e) => setAuditCampusFilter(e.target.value)}
                className="min-h-[44px] rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              >
                <option value="">All campuses</option>
                {CAMPUSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Filter since date"
                value={auditSinceFilter}
                onChange={(e) => setAuditSinceFilter(e.target.value)}
                className="min-h-[44px] rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <button
                type="button"
                onClick={() => refreshAuditLog(0, false)}
                disabled={auditLoading}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
              >
                Apply filters
              </button>
            </div>

            {auditRows.length === 0 ? (
              <EmptyState
                title="No audit entries found"
                description="Every admin and moderator action appears here automatically and cannot be edited or erased."
              />
            ) : (
              <ul className="space-y-3">
                {auditRows.map((row) => (
                  <li key={row.logId} className="rounded-[10px] border border-[var(--line)] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-semibold text-[var(--text)]">
                          {row.action} · {row.actorName} ({row.actorRole})
                        </p>
                        <p className="text-[12px] text-[var(--text-soft)]">
                          {formatDateTime(row.createdAt)} · module: {row.targetModule}
                          {row.campusId ? ` · campus: ${row.campusId}` : ""}
                        </p>
                      </div>
                      {undoneLogIds.has(row.logId) ? (
                        <span className="text-[12px] font-medium text-[var(--text-soft)]">
                          Already undone
                        </span>
                      ) : canUndoAuditRow(row) ? (
                        <button
                          type="button"
                          onClick={() => handleUndoSingle(row)}
                          disabled={busyId === `undo-${row.logId}`}
                          className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-3 text-[13px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
                        >
                          Undo
                        </button>
                      ) : (
                        <span className="text-[12px] text-[var(--text-soft)]">
                          Cannot be undone
                        </span>
                      )}
                    </div>
                    {row.note ? (
                      <p className="mt-1 text-[13px] text-[var(--text)]">Note: {row.note}</p>
                    ) : null}
                    <details className="mt-2 text-[12px] text-[var(--text-soft)]">
                      <summary className="cursor-pointer font-medium text-[var(--text)]">
                        Before &amp; after state
                      </summary>
                      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                        <pre className="overflow-x-auto rounded-[6px] bg-[var(--surface-info)]/60 p-2 text-[12px]">
                          {JSON.stringify(row.beforeState, null, 2)}
                        </pre>
                        <pre className="overflow-x-auto rounded-[6px] bg-[var(--surface-info)]/60 p-2 text-[12px]">
                          {JSON.stringify(row.afterState, null, 2)}
                        </pre>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}

            {auditHasMore ? (
              <button
                type="button"
                disabled={auditLoading}
                onClick={() => refreshAuditLog(auditRows.length, true)}
                className="min-h-[44px] w-full cursor-pointer rounded-[8px] border border-[var(--line)] text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
              >
                {auditLoading ? "Loading..." : `Load ${AUDIT_PAGE_SIZE} more`}
              </button>
            ) : null}
          </div>
        ) : null}

        {/* ================= LOOKUP & PURGE TAB ================= */}
        {activeTab === "safety" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <form onSubmit={handlePrivateLookup} className="space-y-3 rounded-[10px] border border-[var(--line)] p-4">
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                Private contact lookup (logged)
              </h2>
              <p className="text-[12px] text-[var(--text-soft)]">
                Shows email and matric number when needed. Every view is permanently recorded in the audit log.
              </p>
              <input
                type="text"
                required
                value={privateUserId}
                onChange={(e) => setPrivateUserId(e.target.value)}
                placeholder="User ID (UUID)"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <input
                type="text"
                required
                minLength={5}
                value={privateReason}
                onChange={(e) => setPrivateReason(e.target.value)}
                placeholder="Reason (min 5 characters)"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <button
                type="submit"
                disabled={busyId === "private-lookup"}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
              >
                View private contact
              </button>
              {privateResult ? (
                <div className="rounded-[8px] bg-[var(--surface-info)] p-3 text-[13px]">
                  <p><strong>Email:</strong> {privateResult.email ?? "None"}</p>
                  <p><strong>Matric:</strong> {privateResult.matricNumber ?? "Not set"}</p>
                </div>
              ) : null}
            </form>

            <div className="space-y-3 rounded-[10px] border border-[var(--line)] p-4">
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                30-day permanent purge
              </h2>
              <p className="text-[12px] text-[var(--text-soft)]">
                Permanently deletes soft-deleted items older than 30 days.
              </p>
              <ul className="space-y-1 text-[14px] tabular-nums">
                <li>Posts eligible: <strong>{purgePreview.posts}</strong></li>
                <li>Comments eligible: <strong>{purgePreview.comments}</strong></li>
                <li>Fare complaints eligible: <strong>{purgePreview.fareComplaints}</strong></li>
                <li>Places eligible: <strong>{purgePreview.places}</strong></li>
                <li>Place reviews eligible: <strong>{purgePreview.reviews}</strong></li>
                <li>General complaints eligible: <strong>{purgePreview.complaints}</strong></li>
              </ul>
              <input
                type="text"
                value={purgeConfirmText}
                onChange={(e) => setPurgeConfirmText(e.target.value)}
                placeholder="Type PURGE to confirm"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <button
                type="button"
                disabled={busyId === "purge" || purgeConfirmText.trim() !== "PURGE"}
                onClick={handlePurge}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Purge content older than 30 days
              </button>
            </div>

            <div className="space-y-3 rounded-[10px] border border-[var(--line)] p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">
                    Escalated complaints ({serverEscalatedComplaints.length})
                  </h2>
                  <p className="text-[12px] text-[var(--text-soft)]">
                    Complaints where an admin tapped &ldquo;Ask moderator to act&rdquo;. Anonymous identities stay hidden until you submit a logged lookup below.
                  </p>
                </div>
                <Link
                  href="/complaints"
                  className="text-[13px] font-medium text-[var(--brand-primary)] underline"
                >
                  Open Complaints
                </Link>
              </div>

              {serverEscalatedComplaints.length === 0 ? (
                <p className="text-[13px] text-[var(--text-soft)]">
                  No escalated complaints right now.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--line)] rounded-[8px] border border-[var(--line)]">
                  {serverEscalatedComplaints.map((c) => (
                    <li key={c.complaintId} className="space-y-1.5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                        <span>
                          <strong className="text-[var(--text)]">{c.category}</strong> · {c.campusId} ·{" "}
                          {c.isAnonymous ? "Anonymous" : "Named"} · {c.status}
                          {c.removedAt ? " · Hidden" : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAnonComplaintId(c.complaintId);
                            setAnonResult(null);
                          }}
                          className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-3 text-[12px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
                        >
                          Use ID for lookup
                        </button>
                      </div>
                      <p className="text-[14px] text-[var(--text)]">{c.body}</p>
                      {c.escalationNote ? (
                        <p className="text-[12px] text-[var(--status-pending)]">
                          Admin note: {c.escalationNote}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form onSubmit={handleAnonLookup} className="space-y-3 rounded-[10px] border border-[var(--line)] p-4 md:col-span-2">
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                Anonymous complaint author lookup (logged)
              </h2>
              <p className="text-[12px] text-[var(--text-soft)]">
                Moderator-only. Every identity view is permanently recorded in the audit log.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={anonComplaintId}
                  onChange={(e) => setAnonComplaintId(e.target.value)}
                  placeholder="Complaint ID (UUID)"
                  className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                />
                <input
                  type="text"
                  required
                  minLength={5}
                  value={anonReason}
                  onChange={(e) => setAnonReason(e.target.value)}
                  placeholder="Reason (min 5 characters)"
                  className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === "anon-lookup"}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
              >
                View anonymous author
              </button>
              {anonResult ? (
                <div className="rounded-[8px] bg-[var(--surface-info)] p-3 text-[13px]">
                  <p><strong>Display name:</strong> {anonResult.displayName}</p>
                  <p><strong>Email:</strong> {anonResult.email ?? "None"}</p>
                  <p><strong>User ID:</strong> {anonResult.authorId}</p>
                </div>
              ) : null}
            </form>

            <ModeratorYarnPanel
              isPreview={isPreview}
              reportedThreads={reportedYarns}
              onReportedThreadsChange={setReportedYarns}
            />
          </div>
        ) : null}
      </div>

      {/* Freeze confirm dialog */}
      {freezeConfirmAdmin ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          onClick={() => setFreezeConfirmAdmin(null)}
        >
          <div
            className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[18px] font-semibold text-[var(--text)]">
              {freezeConfirmAdmin.isFrozen ? "Unfreeze" : "Freeze"} {freezeConfirmAdmin.displayName}?
            </h2>
            <p className="mt-2 text-[14px] text-[var(--text-soft)]">
              {freezeConfirmAdmin.isFrozen
                ? "This restores their admin scope immediately."
                : "This blocks all their admin actions immediately inside the database."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFreezeConfirmAdmin(null)}
                className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line)] px-4 text-[14px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmFreeze}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
