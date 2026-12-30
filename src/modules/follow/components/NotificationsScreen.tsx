"use client";

import Link from "next/link";
import { useState } from "react";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
  toggleFollowAction,
} from "../follow-actions";
import {
  countUnreadNotifications,
  formatFollowTargetTypeLabel,
  isSafeRelativeLinkPath,
} from "../follow-utils";
import { SEED_PREVIEW_FOLLOWS, SEED_PREVIEW_NOTIFICATIONS } from "../preview-store";
import type { FollowRecord, FollowTargetType, NotificationRecord } from "../types";

const LEVELS = [100, 200, 300, 400, 500] as const;

type ScreenTab = "notifications" | "following";

function formatTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Step 11 Notifications inbox & Following manager.
 * Lets students follow/unfollow campuses, levels, departments, places, and posts
 * (never individual students) to personalize their Feed "For you" tab.
 */
export function NotificationsScreen({
  serverNotifications,
  serverFollows,
  departments,
}: {
  serverNotifications: NotificationRecord[];
  serverFollows: FollowRecord[];
  departments: { id: string; name: string; campusId: string }[];
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [tab, setTab] = useState<ScreenTab>("notifications");
  const [notifications, setNotifications] = useState<NotificationRecord[]>(
    isPreview ? SEED_PREVIEW_NOTIFICATIONS : serverNotifications
  );
  const [follows, setFollows] = useState<FollowRecord[]>(
    isPreview ? SEED_PREVIEW_FOLLOWS : serverFollows
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const unreadCount = countUnreadNotifications(notifications);

  if (!isPreview && !user) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          title="Log in for follows and notifications"
          description="Follow campuses, departments, levels, places, and posts to personalize your For you tab."
          action={
            <button
              type="button"
              onClick={() => openLoginPrompt("follow topics and read notifications")}
              className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-5 text-[14px] font-medium text-white"
            >
              Log in
            </button>
          }
        />
      </div>
    );
  }

  const isFollowed = (type: FollowTargetType, id: string) =>
    follows.some((f) => f.targetType === type && f.targetId === id);

  const handleToggle = async (targetType: FollowTargetType, targetId: string, label: string) => {
    setFeedback(null);
    const currently = isFollowed(targetType, targetId);

    if (currently) {
      setFollows((prev) =>
        prev.filter((f) => !(f.targetType === targetType && f.targetId === targetId))
      );
    } else {
      setFollows((prev) => [
        {
          id: `temp-${targetType}-${targetId}`,
          targetType,
          targetId,
          label,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    }

    if (isPreview) return;

    setBusyId(`${targetType}-${targetId}`);
    const res = await toggleFollowAction({ targetType, targetId, label });
    setBusyId(null);

    if (!res.ok) {
      setFeedback(res.message);
      // Roll back
      setFollows(serverFollows);
    }
  };

  const handleMarkRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    if (isPreview) return;
    await markNotificationReadAction(id);
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (isPreview) return;
    await markAllNotificationsReadAction();
  };

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Following &amp; notifications
          </h1>
          <p className="text-[12px] text-[var(--text-soft)]">
            Follow campuses, departments, levels, places, and posts to power your For you tab.
          </p>
        </div>
        {tab === "notifications" && unreadCount > 0 ? (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-3 text-[13px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
          >
            Mark all read ({unreadCount})
          </button>
        ) : null}
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Notifications and following" className="flex border-b border-[var(--line)] px-2 md:px-4">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "notifications"}
          onClick={() => setTab("notifications")}
          className={`relative min-h-[44px] cursor-pointer px-4 text-[15px] ${
            tab === "notifications"
              ? "font-semibold text-[var(--brand-accent-text)]"
              : "text-[var(--text-soft)]"
          }`}
        >
          Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}
          {tab === "notifications" ? (
            <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--brand-accent)]" aria-hidden="true" />
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "following"}
          onClick={() => setTab("following")}
          className={`relative min-h-[44px] cursor-pointer px-4 text-[15px] ${
            tab === "following"
              ? "font-semibold text-[var(--brand-accent-text)]"
              : "text-[var(--text-soft)]"
          }`}
        >
          Following ({follows.length})
          {tab === "following" ? (
            <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--brand-accent)]" aria-hidden="true" />
          ) : null}
        </button>
      </div>

      {feedback ? (
        <p role="alert" className="mx-4 mt-4 rounded-[8px] bg-[var(--surface-urgent)] px-3 py-2 text-[13px] font-medium text-[var(--status-urgent)] md:mx-6">
          {feedback}
        </p>
      ) : null}

      <div className="px-4 py-4 md:px-6">
        {tab === "notifications" ? (
          notifications.length === 0 ? (
            <EmptyState
              title="No notifications yet"
              description="Updates from things you follow and important moderation notices will show up here."
            />
          ) : (
            <ul className="space-y-2">
              {notifications.map((n) => {
                const safeLink = isSafeRelativeLinkPath(n.linkPath);
                return (
                  <li
                    key={n.id}
                    className={`rounded-[10px] border p-4 ${
                      n.isRead
                        ? "border-[var(--line)] bg-[var(--bg)]"
                        : "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)]/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-semibold text-[var(--text)]">{n.title}</p>
                        <p className="mt-0.5 text-[14px] text-[var(--text)]">{n.body}</p>
                        <p className="mt-1 text-[12px] text-[var(--text-soft)]">{formatTime(n.createdAt)}</p>
                      </div>
                      {!n.isRead ? (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n.id)}
                          className="min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[12px] font-medium text-[var(--brand-primary)]"
                        >
                          Mark read
                        </button>
                      ) : null}
                    </div>
                    {safeLink ? (
                      <Link
                        href={safeLink}
                        className="mt-2 inline-flex text-[13px] font-medium text-[var(--brand-primary)] underline"
                      >
                        Open
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <div className="space-y-6">
            {/* Campuses */}
            <section>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Campuses</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {CAMPUSES.map((c) => {
                  const active = isFollowed("campus", c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={busyId === `campus-${c.id}`}
                      onClick={() => handleToggle("campus", c.id, c.label)}
                      className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 text-[13px] ${
                        active
                          ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                          : "border-[var(--line)] text-[var(--text-soft)]"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: c.dotColorVar }}
                        aria-hidden="true"
                      />
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Levels */}
            <section>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Levels</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {LEVELS.map((lvl) => {
                  const id = String(lvl);
                  const active = isFollowed("level", id);
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={busyId === `level-${id}`}
                      onClick={() => handleToggle("level", id, `${lvl}L`)}
                      className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                        active
                          ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                          : "border-[var(--line)] text-[var(--text-soft)]"
                      }`}
                    >
                      {lvl}L
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Departments */}
            {departments.length > 0 ? (
              <section>
                <h2 className="text-[14px] font-semibold text-[var(--text)]">Departments</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {departments.map((d) => {
                    const active = isFollowed("department", d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        disabled={busyId === `department-${d.id}`}
                        onClick={() => handleToggle("department", d.id, d.name)}
                        className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                          active
                            ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                            : "border-[var(--line)] text-[var(--text-soft)]"
                        }`}
                      >
                        {d.name}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Active follows list (including places & posts) */}
            <section>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">
                Everything you follow
              </h2>
              {follows.length === 0 ? (
                <p className="mt-2 text-[13px] text-[var(--text-soft)]">
                  Tap a campus, level, or department above — or tap Follow on any place or post.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--line)] rounded-[10px] border border-[var(--line)]">
                  {follows.map((f) => (
                    <li key={`${f.targetType}-${f.targetId}`} className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <div>
                        <p className="text-[14px] font-medium text-[var(--text)]">{f.label}</p>
                        <p className="text-[12px] text-[var(--text-soft)]">
                          {formatFollowTargetTypeLabel(f.targetType)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggle(f.targetType, f.targetId, f.label)}
                        className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-3 text-[12px] font-medium text-[var(--text-soft)] hover:text-[var(--text)]"
                      >
                        Unfollow
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
