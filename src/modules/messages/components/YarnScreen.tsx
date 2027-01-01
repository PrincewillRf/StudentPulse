"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { REPORT_REASONS, type ReportReason } from "@/modules/reports/types";
import {
  getYarnUnreadCountsAction,
  loadYarnThreadMessagesAction,
  markYarnThreadReadAction,
  reportYarnThreadAction,
  searchYarnRecipientsAction,
  sendYarnMessageAction,
  setYarnBlockAction,
} from "../messages-actions";
import {
  formatYarnExpiryCountdown,
  hasNewYarnMessages,
  mergeYarnMessages,
  validateYarnMessageBody,
} from "../messages-utils";
import {
  PREVIEW_YARN_USER_ID,
  SEED_PREVIEW_YARN_MESSAGES,
  SEED_PREVIEW_YARN_RECIPIENTS,
  SEED_PREVIEW_YARN_THREADS,
} from "../preview-store";
import {
  YARN_BRAND_NAME,
  YARN_MAX_MESSAGE_LENGTH,
  YARN_THREAD_POLL_INTERVAL_MS,
  YARN_UNREAD_POLL_INTERVAL_MS,
  type YarnMessageRecord,
  type YarnRecipientOption,
  type YarnThreadSummary,
  type YarnUnreadCounts,
} from "../types";

function formatShortTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleTimeString("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCampusName(campusId: string): string {
  if (campusId === "permsite") return "Permsite";
  if (campusId === "ishieke") return "Ishieke";
  if (campusId === "presco") return "Presco";
  if (campusId === "cas") return "CAS";
  return campusId;
}

/**
 * Yarn — lightweight 1-on-1 text chat that auto-wipes after 24 hours.
 * Built dormant behind core_modules.messages.is_enabled (OFF by default in v1).
 */
export function YarnScreen({
  isEnabled,
  currentUserId,
  renderedAtMs,
  serverThreads,
  initialRecipient = null,
  initialMessagesByThread,
  initialUnreadByThread = {},
}: {
  isEnabled: boolean;
  currentUserId: string | null;
  renderedAtMs: number;
  serverThreads: YarnThreadSummary[];
  initialRecipient?: YarnRecipientOption | null;
  initialMessagesByThread?: Record<string, YarnMessageRecord[]>;
  initialUnreadByThread?: YarnUnreadCounts;
}) {
  const { isSupabaseReady, user } = useAuth();
  const isPreview = !isSupabaseReady;
  const effectiveUserId = isPreview ? PREVIEW_YARN_USER_ID : (currentUserId ?? user?.id ?? null);

  const initialThreadList = isPreview ? SEED_PREVIEW_YARN_THREADS : serverThreads;
  const matchedInitialThread = initialRecipient
    ? initialThreadList.find((t) => t.peerId === initialRecipient.userId) ?? null
    : null;

  const [threads, setThreads] = useState<YarnThreadSummary[]>(initialThreadList);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    matchedInitialThread?.threadId ??
      (initialRecipient
        ? null
        : isPreview
          ? SEED_PREVIEW_YARN_THREADS[0]?.threadId ?? null
          : null)
  );
  const [messagesByThread, setMessagesByThread] = useState<
    Record<string, YarnMessageRecord[]>
  >(isPreview ? SEED_PREVIEW_YARN_MESSAGES : (initialMessagesByThread ?? {}));
  const [unreadByThread, setUnreadByThread] = useState<YarnUnreadCounts>(
    initialUnreadByThread
  );
  // Latest messages for interval callbacks without re-subscribing the timer.
  const messagesRef = useRef(messagesByThread);
  useEffect(() => {
    messagesRef.current = messagesByThread;
  }, [messagesByThread]);
  const [activePeer, setActivePeer] = useState<YarnRecipientOption | null>(
    matchedInitialThread ? null : initialRecipient
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<YarnRecipientOption[]>([]);
  const [draft, setDraft] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>("Abusive");
  const [reportNote, setReportNote] = useState("");

  const selectedThread = useMemo(
    () => threads.find((t) => t.threadId === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const activeMessages = useMemo(
    () => (selectedThreadId ? messagesByThread[selectedThreadId] ?? [] : []),
    [messagesByThread, selectedThreadId]
  );

  // Opening/selecting a conversation clears its badge and writes the read marker.
  useEffect(() => {
    if (isPreview || !selectedThreadId) return;
    // Persist the read marker; the row badge is cleared from the openThread
    // event handler and the active row always renders with a zero badge.
    void markYarnThreadReadAction(selectedThreadId);
  }, [selectedThreadId, isPreview]);

  // Live updates for the open thread: poll new messages while the tab is visible.
  useEffect(() => {
    if (isPreview || !selectedThreadId) return;
    const id = selectedThreadId;
    let cancelled = false;

    const poll = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const res = await loadYarnThreadMessagesAction(id);
      if (cancelled || !res.ok) return;
      const current = messagesRef.current[id] ?? [];
      if (!hasNewYarnMessages(current, res.messages)) return;
      const merged = mergeYarnMessages(current, res.messages);
      setMessagesByThread((prev) => ({ ...prev, [id]: merged }));
      // Incoming message while open: keep the thread marked read and badge clear.
      setUnreadByThread((prev) => (prev[id] ? { ...prev, [id]: 0 } : prev));
      void markYarnThreadReadAction(id);
    };

    const timer = setInterval(poll, YARN_THREAD_POLL_INTERVAL_MS);
    const onVisible = () => {
      if (typeof document !== "undefined" && !document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [selectedThreadId, isPreview]);

  // Slow refresh of per-thread unread badges for the conversation list.
  // Inert in preview, when the module is OFF, or for signed-out visitors.
  useEffect(() => {
    if (isPreview || !isEnabled || !effectiveUserId) return;
    let cancelled = false;

    const refresh = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const res = await getYarnUnreadCountsAction();
      if (!cancelled && res.ok) setUnreadByThread(res.counts);
    };

    const timer = setInterval(refresh, YARN_UNREAD_POLL_INTERVAL_MS);
    const onVisible = () => {
      if (typeof document !== "undefined" && !document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isPreview, isEnabled, effectiveUserId]);

  if (!isPreview && !isEnabled) {
    return (
      <div className="px-4 py-12 text-center">
        <div className="mx-auto max-w-md rounded-[12px] border border-[var(--line)] bg-[var(--surface-info)] p-6">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            {YARN_BRAND_NAME} is switched off
          </h1>
          <p className="mt-2 text-[14px] text-[var(--text-soft)]">
            Direct 24-hour chats are not turned on yet. Check back after campus launch, or use Feed and Comments for campus updates.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
          >
            Back to Feed
          </Link>
        </div>
      </div>
    );
  }

  if (!effectiveUserId) {
    return (
      <div className="px-4 py-12 text-center">
        <div className="mx-auto max-w-md rounded-[12px] border border-[var(--line)] p-6">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Sign in to use {YARN_BRAND_NAME}
          </h1>
          <p className="mt-2 text-[14px] text-[var(--text-soft)]">
            Quick 1-on-1 text chats between EBSU students that wipe automatically after 24 hours.
          </p>
          <Link
            href="/login"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
          >
            Log in
          </Link>
        </div>
      </div>
    );
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }

    if (isPreview) {
      const lower = q.toLowerCase();
      setSearchResults(
        SEED_PREVIEW_YARN_RECIPIENTS.filter((r) =>
          r.displayName.toLowerCase().includes(lower)
        )
      );
      return;
    }

    setIsBusy(true);
    const res = await searchYarnRecipientsAction(q);
    setIsBusy(false);
    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }
    setSearchResults(res.users);
    if (res.users.length === 0) {
      setFeedback({ kind: "ok", text: "No matching students found." });
    }
  };

  const openThread = async (thread: YarnThreadSummary) => {
    setFeedback(null);
    setActivePeer(null);
    setReportOpen(false);
    setSelectedThreadId(thread.threadId);
    setUnreadByThread((prev) =>
      prev[thread.threadId] ? { ...prev, [thread.threadId]: 0 } : prev
    );

    if (isPreview || messagesByThread[thread.threadId]) return;

    setLoadingThreadId(thread.threadId);
    const res = await loadYarnThreadMessagesAction(thread.threadId);
    setLoadingThreadId(null);
    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }
    setMessagesByThread((prev) => ({ ...prev, [thread.threadId]: res.messages }));
  };

  const startYarnWith = (recipient: YarnRecipientOption) => {
    setFeedback(null);
    setReportOpen(false);
    const existing = threads.find((t) => t.peerId === recipient.userId);
    if (existing) {
      setSearchResults([]);
      setSearchQuery("");
      void openThread(existing);
      return;
    }
    setSelectedThreadId(null);
    setActivePeer(recipient);
    setSearchResults([]);
    setSearchQuery("");
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const check = validateYarnMessageBody(draft);
    if (!check.ok) {
      setFeedback({ kind: "error", text: check.message });
      return;
    }

    const peerId = selectedThread?.peerId ?? activePeer?.userId;
    const peerName = selectedThread?.peerDisplayName ?? activePeer?.displayName ?? "Student";
    if (!peerId) {
      setFeedback({ kind: "error", text: "Pick a student to start a Yarn." });
      return;
    }

    setIsBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const expiresIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      if (isPreview) {
        const threadId = selectedThread?.threadId ?? `preview-thread-${peerId}`;
        const newMsg: YarnMessageRecord = {
          messageId: `preview-msg-${Date.now()}`,
          senderId: effectiveUserId,
          body: check.body,
          createdAt: nowIso,
          expiresAt: expiresIso,
        };
        setMessagesByThread((prev) => ({
          ...prev,
          [threadId]: [...(prev[threadId] ?? []), newMsg],
        }));
        setThreads((prev) => {
          const exists = prev.some((t) => t.threadId === threadId);
          const updated: YarnThreadSummary = {
            threadId,
            peerId,
            peerDisplayName: peerName,
            lastMessageBody: check.body,
            lastMessageAt: nowIso,
            lastMessageExpiresAt: expiresIso,
            isBlockedByMe: false,
            hasBlockedMe: false,
            hasOpenReportByMe: false,
          };
          return exists
            ? [updated, ...prev.filter((t) => t.threadId !== threadId)]
            : [updated, ...prev];
        });
        setSelectedThreadId(threadId);
        setActivePeer(null);
        setDraft("");
        return;
      }

      const res = await sendYarnMessageAction({ recipientId: peerId, body: check.body });
      if (!res.ok) {
        setFeedback({ kind: "error", text: res.message });
        return;
      }
      const newMsg: YarnMessageRecord = {
        messageId: res.messageId,
        senderId: effectiveUserId,
        body: check.body,
        createdAt: nowIso,
        expiresAt: res.expiresAt,
      };
      setMessagesByThread((prev) => ({
        ...prev,
        [res.threadId]: [...(prev[res.threadId] ?? []), newMsg],
      }));
      setThreads((prev) => {
        const prior = prev.find((t) => t.threadId === res.threadId);
        const updated: YarnThreadSummary = {
          threadId: res.threadId,
          peerId,
          peerDisplayName: peerName,
          lastMessageBody: check.body,
          lastMessageAt: nowIso,
          lastMessageExpiresAt: res.expiresAt,
          isBlockedByMe: prior?.isBlockedByMe ?? false,
          hasBlockedMe: prior?.hasBlockedMe ?? false,
          hasOpenReportByMe: prior?.hasOpenReportByMe ?? false,
        };
        return [updated, ...prev.filter((t) => t.threadId !== res.threadId)];
      });
      setSelectedThreadId(res.threadId);
      setActivePeer(null);
      setDraft("");
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleBlock = async (thread: YarnThreadSummary) => {
    setFeedback(null);
    const nextBlocked = !thread.isBlockedByMe;
    setIsBusy(true);
    try {
      if (!isPreview) {
        const res = await setYarnBlockAction({
          targetUserId: thread.peerId,
          blocked: nextBlocked,
        });
        if (!res.ok) {
          setFeedback({ kind: "error", text: res.message });
          return;
        }
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.threadId === thread.threadId ? { ...t, isBlockedByMe: nextBlocked } : t
        )
      );
      setFeedback({
        kind: "ok",
        text: nextBlocked
          ? `Blocked ${thread.peerDisplayName}. They can no longer send you Yarn messages.`
          : `Unblocked ${thread.peerDisplayName}.`,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread) return;
    setFeedback(null);
    setIsBusy(true);
    try {
      if (!isPreview) {
        const res = await reportYarnThreadAction({
          threadId: selectedThread.threadId,
          reason: reportReason,
          note: reportNote,
        });
        if (!res.ok) {
          setFeedback({ kind: "error", text: res.message });
          return;
        }
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.threadId === selectedThread.threadId
            ? { ...t, hasOpenReportByMe: true }
            : t
        )
      );
      setReportOpen(false);
      setReportNote("");
      setFeedback({
        kind: "ok",
        text: "Report sent to moderators. This Yarn is held from the 24-hour wipe until reviewed.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const activeTitle = selectedThread?.peerDisplayName ?? activePeer?.displayName ?? null;
  const isBlocked = Boolean(selectedThread?.isBlockedByMe || selectedThread?.hasBlockedMe);

  return (
    <div className="space-y-4 px-4 py-4 md:px-6">
      <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-info)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--text)]">
              {YARN_BRAND_NAME}
            </h1>
            <p className="text-[12px] text-[var(--text-soft)]">
              Text-only 1-on-1 chats. Messages wipe automatically after 24 hours (reported chats are held for moderator review).
            </p>
          </div>
          {isPreview ? (
            <span className="rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--text-soft)]">
              Preview (OFF in v1)
            </span>
          ) : null}
        </div>
      </div>

      {/* Start a new Yarn */}
      <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search student name to start a Yarn..."
          aria-label="Search student name"
          className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <button
          type="submit"
          disabled={isBusy}
          className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
        >
          Find
        </button>
      </form>

      {searchResults.length > 0 ? (
        <ul className="divide-y divide-[var(--line)] rounded-[10px] border border-[var(--line)] bg-[var(--bg)]">
          {searchResults.map((student) => (
            <li key={student.userId} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-[var(--text)]">
                  {student.displayName}
                </p>
                <p className="text-[12px] text-[var(--text-soft)]">
                  {formatCampusName(student.homeCampusId)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => startYarnWith(student)}
                className="min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border border-[var(--brand-primary)] px-3 text-[13px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
              >
                Start Yarn
              </button>
            </li>
          ))}
        </ul>
      ) : null}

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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[260px_1fr]">
        {/* Active 24h thread list */}
        <section aria-label="Active Yarn conversations" className="space-y-2">
          <h2 className="text-[14px] font-semibold text-[var(--text)]">
            Active (last 24h)
          </h2>
          {threads.length === 0 ? (
            <div className="rounded-[10px] border border-[var(--line)] p-4 text-[13px] text-[var(--text-soft)]">
              No active Yarns right now. Search a student above to send a quick note.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--line)] overflow-hidden rounded-[10px] border border-[var(--line)]">
              {threads.map((t) => {
                const active = t.threadId === selectedThreadId;
                // The open conversation is always treated as read on screen.
                const unreadCount = active ? 0 : (unreadByThread[t.threadId] ?? 0);
                return (
                  <li key={t.threadId}>
                    <button
                      type="button"
                      onClick={() => void openThread(t)}
                      aria-current={active ? "true" : undefined}
                      className={`flex min-h-[56px] w-full cursor-pointer flex-col items-start gap-0.5 px-3 py-2.5 text-left ${
                        active
                          ? "bg-[var(--brand-accent-tint)] text-[var(--text)]"
                          : "bg-[var(--bg)] hover:bg-[var(--surface-info)]"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[14px] font-semibold text-[var(--text)]">
                            {t.peerDisplayName}
                          </span>
                          {unreadCount > 0 ? (
                            <span
                              aria-label={`${unreadCount} unread message${unreadCount === 1 ? "" : "s"}`}
                              className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--status-urgent)] px-1 text-[11px] font-bold leading-none text-white tabular-nums"
                            >
                              {unreadCount > 9 ? "9+" : unreadCount}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-[12px] text-[var(--text-soft)]">
                          {formatShortTime(t.lastMessageAt)}
                        </span>
                      </div>
                      <p className="w-full truncate text-[12px] text-[var(--text-soft)]">
                        {t.lastMessageBody ?? "New Yarn"}
                      </p>
                      <span className="text-[12px] text-[var(--text-soft)]">
                        {t.hasOpenReportByMe
                          ? "Held for review"
                          : formatYarnExpiryCountdown(t.lastMessageExpiresAt, renderedAtMs)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Active conversation pane */}
        <section
          aria-label="Conversation"
          className="flex min-h-[320px] flex-col rounded-[10px] border border-[var(--line)] bg-[var(--bg)]"
        >
          {!activeTitle ? (
            <div className="flex flex-1 items-center justify-center p-4">
              <EmptyState
                title="Pick a Yarn or start a new one"
                description="Everything stays text-only and disappears automatically after 24 hours."
              />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">
                    {activeTitle}
                  </h2>
                  <p className="text-[12px] text-[var(--text-soft)]">
                    {selectedThread?.hasOpenReportByMe
                      ? "Reported — held for moderator review"
                      : "Auto-wipes after 24 hours"}
                  </p>
                </div>
                {selectedThread ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleBlock(selectedThread)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-3 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                    >
                      {selectedThread.isBlockedByMe ? "Unblock" : "Block"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || selectedThread.hasOpenReportByMe}
                      onClick={() => setReportOpen((v) => !v)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--status-urgent)] px-3 text-[13px] font-medium text-[var(--status-urgent)] hover:bg-[var(--surface-urgent)] disabled:opacity-50"
                    >
                      {selectedThread.hasOpenReportByMe ? "Reported" : "Report"}
                    </button>
                  </div>
                ) : null}
              </div>

              {reportOpen && selectedThread ? (
                <form
                  onSubmit={handleReportSubmit}
                  className="space-y-2 border-b border-[var(--line)] bg-[var(--surface-urgent)]/40 px-4 py-3"
                >
                  <p className="text-[12px] font-medium text-[var(--status-urgent)]">
                    Reporting freezes this Yarn from the 24-hour wipe so a moderator can review it.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Report reason"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value as ReportReason)}
                      className="min-h-[44px] rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px]"
                    >
                      {REPORT_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      maxLength={300}
                      value={reportNote}
                      onChange={(e) => setReportNote(e.target.value)}
                      placeholder="Short note (optional)"
                      className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[14px]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--status-urgent)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
                    >
                      Send report
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportOpen(false)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}

              <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
                {loadingThreadId === selectedThreadId ? (
                  <div className="space-y-2">
                    <div className="sp-skeleton h-10 w-3/4 rounded-[8px]" />
                    <div className="sp-skeleton ml-auto h-10 w-2/3 rounded-[8px]" />
                  </div>
                ) : activeMessages.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-soft)]">
                    Say hello — messages vanish automatically 24 hours after sending.
                  </p>
                ) : (
                  activeMessages.map((msg) => {
                    const isMine = msg.senderId === effectiveUserId;
                    return (
                      <div
                        key={msg.messageId}
                        className={`max-w-[85%] rounded-[10px] border px-3 py-2 text-[14px] ${
                          isMine
                            ? "ml-auto border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--text)]"
                            : "mr-auto border-[var(--line)] bg-[var(--surface-info)] text-[var(--text)]"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                          {formatShortTime(msg.createdAt)} ·{" "}
                          {formatYarnExpiryCountdown(msg.expiresAt, renderedAtMs)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSend} className="border-t border-[var(--line)] p-3">
                {isBlocked ? (
                  <p className="text-[13px] text-[var(--status-urgent)]">
                    Messaging is blocked in this conversation.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={YARN_MAX_MESSAGE_LENGTH}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder={`Send a ${YARN_BRAND_NAME}...`}
                        aria-label={`Message for ${activeTitle}`}
                        className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
                      />
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="min-h-[44px] shrink-0 cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
                      >
                        Send
                      </button>
                    </div>
                    <p className="text-right text-[12px] tabular-nums text-[var(--text-soft)]">
                      {draft.length}/{YARN_MAX_MESSAGE_LENGTH}
                    </p>
                  </div>
                )}
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
