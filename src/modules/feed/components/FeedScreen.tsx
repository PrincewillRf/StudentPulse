"use client";

import Link from "next/link";
import { use, useMemo, useState, useSyncExternalStore } from "react";
import { io } from "next/cache";
import { CAMPUSES, DEFAULT_FEED_TAB, isSupabaseConfigured } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { hasAnyFeedFollows, matchesForYouPost } from "@/modules/follow/follow-utils";
import type { FollowLookupSets } from "@/modules/follow/types";
import { loadPreviewProfile } from "@/modules/profiles/public-preview";
import type { DepartmentRecord, FacultyRecord } from "@/modules/profiles/types";
import {
  computeTodayCounts,
  filterFeedPosts,
  shuffleRecentPosts,
} from "../feed-utils";
import { loadPreviewPosts } from "../preview-store";
import type { FeedPost } from "../types";
import { PostCard } from "./PostCard";

function subscribeStorage(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function getPreviewCampusSnapshot(): string | null {
  if (isSupabaseConfigured()) return null;
  const saved = loadPreviewProfile();
  return !saved.isDeleted && saved.homeCampusId ? saved.homeCampusId : null;
}

function getPreviewPostsSnapshot(): string {
  if (isSupabaseConfigured()) return "";
  return JSON.stringify(loadPreviewPosts());
}

/**
 * Step 4 Feed screen:
 * - Always opens on "All" (never remembers the last tab)
 * - Today bar: notices, events, fare range placeholder
 * - Campus tabs: All, My campus (when set), For you (Step 11), 4 campuses
 * - Faculty/department filter icon + sheet
 * - Shuffles recent posts across campuses
 */
export function FeedScreen({
  serverPosts,
  serverHomeCampusId,
  faculties,
  departments,
  fareRangeLabel = "Fares: not enough votes yet",
  followSets = { campuses: [], departments: [], levels: [], places: [], posts: [] },
}: {
  serverPosts: FeedPost[];
  serverHomeCampusId: string | null;
  faculties: FacultyRecord[];
  departments: DepartmentRecord[];
  fareRangeLabel?: string;
  followSets?: FollowLookupSets;
}) {
  use(io());
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const [activeTab, setActiveTab] = useState<string>(DEFAULT_FEED_TAB);
  const [filterOpen, setFilterOpen] = useState(false);
  const [facultyFilterId, setFacultyFilterId] = useState<string>("");
  const [deptFilterId, setDeptFilterId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  // Stable deterministic seed per mount so order does not jitter while filtering.
  const [shuffleSeed] = useState<number>(() => 20261226);

  const previewCampusId = useSyncExternalStore(
    subscribeStorage,
    getPreviewCampusSnapshot,
    () => null
  );
  const previewPostsJson = useSyncExternalStore(
    subscribeStorage,
    getPreviewPostsSnapshot,
    () => ""
  );

  const homeCampusId = serverHomeCampusId ?? previewCampusId;

  const allPosts = useMemo<FeedPost[]>(() => {
    if (isSupabaseReady) return serverPosts;
    if (!previewPostsJson) return [];
    try {
      return JSON.parse(previewPostsJson) as FeedPost[];
    } catch {
      return [];
    }
  }, [isSupabaseReady, serverPosts, previewPostsJson]);

  const shuffledPosts = useMemo(
    () => shuffleRecentPosts(allPosts, shuffleSeed),
    [allPosts, shuffleSeed]
  );

  const todayCounts = useMemo(() => computeTodayCounts(allPosts), [allPosts]);

  const isLoggedIn = Boolean(user);
  const canUseForYou = isLoggedIn || !isSupabaseReady;

  const tabs = useMemo(() => {
    const base = [{ id: "all", label: "All" }];
    if (homeCampusId) {
      base.push({ id: "my-campus", label: "My campus" });
    }
    if (canUseForYou) {
      base.push({ id: "for-you", label: "For you" });
    }
    for (const c of CAMPUSES) {
      base.push({ id: c.id, label: c.label });
    }
    return base;
  }, [homeCampusId, canUseForYou]);

  const effectiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : DEFAULT_FEED_TAB;

  const visiblePosts = useMemo(() => {
    const base = filterFeedPosts(shuffledPosts, {
      tab: effectiveTab,
      homeCampusId,
      facultyId: facultyFilterId || null,
      departmentId: deptFilterId || null,
      searchQuery,
    });
    if (effectiveTab === "for-you") {
      return base.filter((post) => matchesForYouPost(post, followSets));
    }
    return base;
  }, [
    shuffledPosts,
    effectiveTab,
    homeCampusId,
    facultyFilterId,
    deptFilterId,
    searchQuery,
    followSets,
  ]);

  const hasActiveFilter = Boolean(facultyFilterId || deptFilterId || searchQuery.trim());

  return (
    <div>
      {/* One-line Today bar */}
      <div className="flex items-center justify-between gap-2 bg-[var(--surface-info)] px-4 py-2 text-[12px] text-[var(--text)]">
        <span>
          Today: {todayCounts.notices} {todayCounts.notices === 1 ? "notice" : "notices"} ·{" "}
          {todayCounts.events} {todayCounts.events === 1 ? "event" : "events"} · {fareRangeLabel}
        </span>
      </div>

      {/* Campus tabs + Filter icon */}
      <div className="flex items-center border-b border-[var(--line)]">
        <div
          role="tablist"
          aria-label="Filter feed by campus"
          className="flex flex-1 overflow-x-auto px-2"
        >
          {tabs.map((tab) => {
            const isActive = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[44px] shrink-0 cursor-pointer px-3 text-[15px] transition-colors ${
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

        <button
          type="button"
          aria-label="Filter by faculty or department"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((prev) => !prev)}
          className={`flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center border-l border-[var(--line)] ${
            hasActiveFilter
              ? "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
              : "text-[var(--text-soft)] hover:text-[var(--text)]"
          }`}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="4" y1="6" x2="20" y2="6" />
            <line x1="7" y1="12" x2="17" y2="12" />
            <line x1="10" y1="18" x2="14" y2="18" />
          </svg>
        </button>
      </div>

      {/* Expandable faculty/department search filter panel */}
      {filterOpen ? (
        <div className="space-y-3 border-b border-[var(--line)] bg-[var(--bg)] px-4 py-3">
          <div>
            <label htmlFor="feed-search" className="block text-[12px] font-medium text-[var(--text)]">
              Search posts, venue, or department
            </label>
            <input
              id="feed-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. CSC 201, shuttle, Hall B"
              className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="feed-filter-faculty" className="block text-[12px] font-medium text-[var(--text)]">
                Faculty
              </label>
              <select
                id="feed-filter-faculty"
                value={facultyFilterId}
                onChange={(e) => setFacultyFilterId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
              >
                <option value="">All faculties</option>
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="feed-filter-dept" className="block text-[12px] font-medium text-[var(--text)]">
                Department
              </label>
              <select
                id="feed-filter-dept"
                value={deptFilterId}
                onChange={(e) => setDeptFilterId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
              >
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={() => {
                setFacultyFilterId("");
                setDeptFilterId("");
                setSearchQuery("");
              }}
              className="min-h-[44px] cursor-pointer text-[12px] font-medium text-[var(--brand-primary)] underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Compact New Post action bar */}
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
        <span className="text-[12px] text-[var(--text-soft)]">
          {!isSupabaseReady
            ? "Preview mode (sample posts)"
            : isLoggedIn
              ? `Signed in as ${user?.email}`
              : "Reading as guest"}
        </span>
        {isLoggedIn || !isSupabaseReady ? (
          <Link
            href="/new-post"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            New post
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => openLoginPrompt("post")}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            New post
          </button>
        )}
      </div>

      {/* Live For you tab (powered by Step 11 follows; logged-in only) */}
      {effectiveTab === "for-you" && !hasAnyFeedFollows(followSets) ? (
        <EmptyState
          title="Personalize your For you tab"
          description="Follow campuses, departments, levels, places, and posts to see matching updates here."
          action={
            <Link
              href="/notifications"
              className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white"
            >
              Choose what to follow
            </Link>
          }
        />
      ) : visiblePosts.length === 0 ? (
        <EmptyState
          title="No posts match yet"
          description={
            hasActiveFilter
              ? "Try clearing your faculty, department, or search filter."
              : "Be the first to share an update for this campus."
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {visiblePosts.map((post) => (
            <li key={post.id}>
              <PostCard
                post={post}
                isLoggedIn={isLoggedIn}
                homeCampusId={homeCampusId}
                onGuestPrompt={openLoginPrompt}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
