"use client";

import Link from "next/link";
import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { io } from "next/cache";
import { CAMPUSES, DEFAULT_FEED_TAB, isSupabaseConfigured } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState, ErrorState } from "@/modules/core/components/StateViews";
import { hasAnyFeedFollows, matchesForYouPost } from "@/modules/follow/follow-utils";
import type { FollowLookupSets } from "@/modules/follow/types";
import { loadPreviewProfile } from "@/modules/profiles/public-preview";
import type { DepartmentRecord, FacultyRecord } from "@/modules/profiles/types";
import { loadFeedPostsPageAction } from "../feed-actions";
import {
  computeTodayCounts,
  filterFeedPosts,
  sortFeedPostsNewestFirst,
} from "../feed-utils";
import { loadPreviewPosts } from "../preview-store";
import type { FeedCursor, FeedPost, FeedQueryOptions } from "../types";
import { PostCard } from "./PostCard";

const FEED_PAGE_SIZE = 20;
const EMPTY_POSTS: FeedPost[] = [];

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

function resolveCampusFilter(
  tab: string,
  homeCampusId: string | null
): string | null {
  if (tab === "all" || tab === "for-you") return null;
  if (tab === "my-campus") return homeCampusId ?? null;
  return tab;
}

function mergeUniquePosts(
  existing: readonly FeedPost[],
  incoming: readonly FeedPost[]
): FeedPost[] {
  const seen = new Set(existing.map((p) => p.id));
  const merged = [...existing];
  for (const post of incoming) {
    if (!seen.has(post.id)) {
      seen.add(post.id);
      merged.push(post);
    }
  }
  return merged;
}

/**
 * Campus-editorial Feed screen (Phase 3):
 * - Always opens on "All" (never remembers the last tab)
 * - Strictly newest-first DB order (created_at DESC, id DESC) — no client shuffling
 * - Keyset cursor pagination + server-side campus/faculty/department/search filters
 * - Aligned campus filter bar + New post CTA; readable 680px editorial column on desktop
 * - Compact summary strip shows notice/event counts only when > 0 (no fares)
 */
export function FeedScreen({
  serverPosts,
  initialNextCursor = null,
  initialHasMore = false,
  serverHomeCampusId,
  faculties,
  departments,
  followSets = { campuses: [], departments: [], levels: [], places: [], posts: [] },
  yarnEnabled = false,
}: {
  serverPosts: FeedPost[];
  initialNextCursor?: FeedCursor | null;
  initialHasMore?: boolean;
  serverHomeCampusId: string | null;
  faculties: FacultyRecord[];
  departments: DepartmentRecord[];
  followSets?: FollowLookupSets;
  yarnEnabled?: boolean;
}) {
  use(io());
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const [activeTab, setActiveTab] = useState<string>(DEFAULT_FEED_TAB);
  const [filterOpen, setFilterOpen] = useState(false);
  const [facultyFilterId, setFacultyFilterId] = useState<string>("");
  const [deptFilterId, setDeptFilterId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [pagedState, setPagedState] = useState<{
    key: string;
    base: FeedPost[];
    posts: FeedPost[];
    nextCursor: FeedCursor | null;
    hasMore: boolean;
  } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorState, setErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const requestSeqRef = useRef(0);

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
  const activeCampusFilter = resolveCampusFilter(effectiveTab, homeCampusId);
  const trimmedSearch = searchQuery.trim();
  const isDefaultQuery =
    !activeCampusFilter && !facultyFilterId && !deptFilterId && !trimmedSearch;
  const queryKey = `${activeCampusFilter ?? ""}|${facultyFilterId}|${deptFilterId}|${trimmedSearch}`;

  const activePagedState =
    pagedState &&
    pagedState.key === queryKey &&
    (!isDefaultQuery || pagedState.base === serverPosts)
      ? pagedState
      : null;

  const pagedPosts = activePagedState
    ? activePagedState.posts
    : isDefaultQuery
      ? serverPosts
      : EMPTY_POSTS;
  const nextCursor = activePagedState
    ? activePagedState.nextCursor
    : isDefaultQuery
      ? initialNextCursor
      : null;
  const hasMore = activePagedState
    ? activePagedState.hasMore
    : isDefaultQuery
      ? initialHasMore
      : false;
  const isFilterLoading = isSupabaseReady && !isDefaultQuery && loadingKey === queryKey;
  const loadError = errorState?.key === queryKey ? errorState.message : null;

  const buildQueryOptions = useCallback(
    (cursor: FeedCursor | null): FeedQueryOptions => ({
      limit: FEED_PAGE_SIZE,
      cursor,
      campusId: activeCampusFilter,
      facultyId: facultyFilterId || null,
      departmentId: deptFilterId || null,
      searchQuery: trimmedSearch || null,
    }),
    [activeCampusFilter, facultyFilterId, deptFilterId, trimmedSearch]
  );

  // Re-fetch page 1 from the database when filters change so pagination stays exact.
  // Default query reads serverPosts directly without calling setState in an effect.
  useEffect(() => {
    if (!isSupabaseReady || isDefaultQuery) return;

    const seq = ++requestSeqRef.current;
    const delayMs = trimmedSearch ? 250 : 0;
    const timer = window.setTimeout(async () => {
      setLoadingKey(queryKey);
      setErrorState(null);
      try {
        const result = await loadFeedPostsPageAction(buildQueryOptions(null));
        if (seq !== requestSeqRef.current) return;
        setPagedState({
          key: queryKey,
          base: serverPosts,
          posts: result.posts,
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
        });
      } catch {
        if (seq !== requestSeqRef.current) return;
        setErrorState({
          key: queryKey,
          message: "Could not load matching posts right now.",
        });
      } finally {
        if (seq === requestSeqRef.current) setLoadingKey(null);
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      requestSeqRef.current += 1;
    };
  }, [
    isSupabaseReady,
    isDefaultQuery,
    queryKey,
    trimmedSearch,
    buildQueryOptions,
    serverPosts,
  ]);

  const handleLoadMore = async () => {
    if (!isSupabaseReady || !hasMore || !nextCursor || isLoadingMore) return;
    const seq = ++requestSeqRef.current;
    const targetKey = queryKey;
    const targetBase = serverPosts;
    setIsLoadingMore(true);
    setErrorState(null);
    try {
      const result = await loadFeedPostsPageAction(buildQueryOptions(nextCursor));
      if (seq !== requestSeqRef.current) return;
      setPagedState((prev) => {
        const currentPosts =
          prev &&
          prev.key === targetKey &&
          (!isDefaultQuery || prev.base === targetBase)
            ? prev.posts
            : isDefaultQuery
              ? targetBase
              : [];
        return {
          key: targetKey,
          base: targetBase,
          posts: mergeUniquePosts(currentPosts, result.posts),
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
        };
      });
    } catch {
      if (seq !== requestSeqRef.current) return;
      setErrorState({
        key: targetKey,
        message: "Could not load more posts. Please try again.",
      });
    } finally {
      if (seq === requestSeqRef.current) setIsLoadingMore(false);
    }
  };

  const allPosts = useMemo<FeedPost[]>(() => {
    if (isSupabaseReady) return pagedPosts;
    if (!previewPostsJson) return [];
    try {
      return sortFeedPostsNewestFirst(JSON.parse(previewPostsJson) as FeedPost[]);
    } catch {
      return [];
    }
  }, [isSupabaseReady, pagedPosts, previewPostsJson]);

  const todayCounts = useMemo(() => computeTodayCounts(allPosts), [allPosts]);

  const visiblePosts = useMemo(() => {
    if (isSupabaseReady) {
      if (effectiveTab === "for-you") {
        return allPosts.filter((post) => matchesForYouPost(post, followSets));
      }
      return allPosts;
    }

    const base = filterFeedPosts(allPosts, {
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
    isSupabaseReady,
    allPosts,
    effectiveTab,
    homeCampusId,
    facultyFilterId,
    deptFilterId,
    searchQuery,
    followSets,
  ]);

  const hasActiveFilter = Boolean(facultyFilterId || deptFilterId || searchQuery.trim());
  const summaryParts = [
    todayCounts.notices > 0
      ? `${todayCounts.notices} ${todayCounts.notices === 1 ? "notice" : "notices"}`
      : null,
    todayCounts.events > 0
      ? `${todayCounts.events} ${todayCounts.events === 1 ? "event" : "events"}`
      : null,
  ].filter(Boolean);

  const newPostButton =
    isLoggedIn || !isSupabaseReady ? (
      <Link
        href="/new-post"
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
      >
        New post
      </Link>
    ) : (
      <button
        type="button"
        onClick={() => openLoginPrompt("post")}
        className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
      >
        New post
      </button>
    );

  return (
    <div className="mx-auto w-full max-w-[680px]">
      {/* Aligned campus filter bar + desktop New post button */}
      <div className="border-b border-[var(--line)] bg-[var(--bg)]">
        <div className="flex min-h-[48px] items-stretch gap-1 px-2 sm:min-h-[63px] sm:px-4">
          <div
            role="tablist"
            aria-label="Filter feed by campus"
            className="flex min-w-0 flex-1 items-stretch overflow-x-auto"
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
                  className={`relative flex min-h-[44px] shrink-0 cursor-pointer items-center px-3 text-[14px] transition-colors sm:px-3.5 ${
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

          <div className="flex shrink-0 items-center">
            <button
              type="button"
              aria-label="Filter by faculty or department"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((prev) => !prev)}
              className={`flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors ${
                hasActiveFilter
                  ? "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                  : "text-[var(--text-soft)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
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

          {/* On tablet/desktop, keep Post CTA aligned right beside campus filters */}
          <div className="hidden shrink-0 items-center pl-1 sm:flex">{newPostButton}</div>
        </div>
      </div>

      {/* Expandable faculty/department search filter panel */}
      {filterOpen ? (
        <div className="space-y-3 border-b border-[var(--line)] bg-[var(--surface-muted)] px-4 py-4 sm:px-5">
          <div>
            <label
              htmlFor="feed-search"
              className="block text-[13px] font-medium text-[var(--text)]"
            >
              Search posts, venue, or spot
            </label>
            <input
              id="feed-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. CSC 201, shuttle, Hall B"
              className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[16px] text-[var(--text)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="feed-filter-faculty"
                className="block text-[13px] font-medium text-[var(--text)]"
              >
                Faculty
              </label>
              <select
                id="feed-filter-faculty"
                value={facultyFilterId}
                onChange={(e) => setFacultyFilterId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[16px] text-[var(--text)]"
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
              <label
                htmlFor="feed-filter-dept"
                className="block text-[13px] font-medium text-[var(--text)]"
              >
                Department
              </label>
              <select
                id="feed-filter-dept"
                value={deptFilterId}
                onChange={(e) => setDeptFilterId(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[16px] text-[var(--text)]"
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
              className="min-h-[44px] cursor-pointer text-[13px] font-medium text-[var(--brand-primary)] underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Compact summary (counts only when > 0, no fares) + mobile New post CTA */}
      {summaryParts.length > 0 || !isSupabaseReady ? (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--surface-muted)] px-4 py-2 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[var(--text-soft)]">
            {summaryParts.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 tabular-nums text-[var(--text)]">
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-accent)]"
                  aria-hidden="true"
                />
                <span>
                  {summaryParts.join(" · ")}
                  {isSupabaseReady && hasMore ? " (loaded)" : " in last 24h"}
                </span>
              </span>
            ) : null}
            {!isSupabaseReady ? (
              <span className="text-[12px] text-[var(--text-soft)]">
                Preview mode (sample posts)
              </span>
            ) : null}
          </div>
          <div className="shrink-0 sm:hidden">{newPostButton}</div>
        </div>
      ) : (
        <div className="flex items-center justify-end border-b border-[var(--line)] px-4 py-2 sm:hidden">
          {newPostButton}
        </div>
      )}

      {loadError ? (
        <ErrorState
          title="Could not load updates"
          message={`${loadError} Check your connection and try again.`}
          onRetry={() => {
            if (!isDefaultQuery) {
              setErrorState(null);
              setSearchQuery((prev) => prev);
            } else {
              window.location.reload();
            }
          }}
        />
      ) : null}

      {isFilterLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="divide-y divide-[var(--line)] border-b border-[var(--line)]"
        >
          <span className="sr-only">Loading matching posts...</span>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="space-y-3 px-4 py-4 sm:px-5 sm:py-5" aria-hidden="true">
              <div className="flex items-center justify-between gap-2">
                <div className="sp-skeleton h-3.5 w-28" />
                <div className="sp-skeleton h-3.5 w-10" />
              </div>
              <div className="space-y-2">
                <div className="sp-skeleton h-4 w-full" />
                <div className="sp-skeleton h-4 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      ) : effectiveTab === "for-you" && !hasAnyFeedFollows(followSets) ? (
        <EmptyState
          title="Set up your For you feed"
          description="Follow Permsite, Ishieke, Presco, or CAS — plus your department and level — to see only relevant updates here."
          action={
            <Link
              href="/notifications"
              className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Follow campuses &amp; departments
            </Link>
          }
        />
      ) : visiblePosts.length === 0 ? (
        <EmptyState
          title={hasActiveFilter ? "No matching campus updates" : "Quiet on this campus right now"}
          description={
            hasActiveFilter
              ? "Try clearing your faculty, department, or search term to view recent notices and events."
              : "Share a lecture notice, event, deal, or lost item for students on this campus."
          }
          action={
            hasActiveFilter ? (
              <button
                type="button"
                onClick={() => {
                  setFacultyFilterId("");
                  setDeptFilterId("");
                  setSearchQuery("");
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="divide-y divide-[var(--line)] border-b border-[var(--line)]">
            {visiblePosts.map((post) => (
              <li key={post.id} className="min-w-0">
                <PostCard
                  post={post}
                  isLoggedIn={isLoggedIn}
                  homeCampusId={homeCampusId}
                  yarnEnabled={yarnEnabled}
                  onGuestPrompt={openLoginPrompt}
                />
              </li>
            ))}
          </ul>

          {isSupabaseReady && hasMore ? (
            <div className="px-4 py-5 text-center sm:px-5">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={handleLoadMore}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-5 text-[14px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-60"
              >
                {isLoadingMore ? "Loading..." : "Load more posts"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
