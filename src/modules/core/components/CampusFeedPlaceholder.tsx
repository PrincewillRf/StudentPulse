"use client";

import { useState } from "react";
import { CAMPUSES, DEFAULT_FEED_TAB } from "../config";
import { useAuth } from "../auth-context";
import { EmptyState } from "./StateViews";

interface PlaceholderCard {
  id: string;
  campusId: string;
  campusLabel: string;
  dotColorVar: string;
  type: "Notice" | "Event" | "Deal" | "Lost";
  age: string;
  summary: string;
}

const SAMPLE_CARDS: PlaceholderCard[] = [
  {
    id: "sample-1",
    campusId: "permsite",
    campusLabel: "Permsite",
    dotColorVar: "var(--campus-permsite)",
    type: "Notice",
    age: "Sample",
    summary:
      "Placeholder notice card for Permsite. Real posts appear after Step 4 (Feed).",
  },
  {
    id: "sample-2",
    campusId: "ishieke",
    campusLabel: "Ishieke",
    dotColorVar: "var(--campus-ishieke)",
    type: "Event",
    age: "Sample",
    summary:
      "Placeholder event card for Ishieke. Guests can read; login is needed to interact.",
  },
  {
    id: "sample-3",
    campusId: "presco",
    campusLabel: "Presco",
    dotColorVar: "var(--campus-presco)",
    type: "Lost",
    age: "Sample",
    summary:
      "Placeholder Lost item card for Presco. Photos and contact stay hidden for guests.",
  },
  {
    id: "sample-4",
    campusId: "cas",
    campusLabel: "CAS",
    dotColorVar: "var(--campus-cas)",
    type: "Deal",
    age: "Sample",
    summary:
      "Placeholder deal card for CAS. Filter across campuses using the tabs above.",
  },
];

const FEED_TABS = [
  { id: "all", label: "All" },
  ...CAMPUSES.map((c) => ({ id: c.id, label: c.label })),
];

/**
 * Step 1 Feed placeholder with campus tabs (All, Permsite, Ishieke, Presco, CAS).
 * Always opens on "All" and never remembers the last selected tab.
 */
export function CampusFeedPlaceholder({
  homeCampusId = null,
}: {
  homeCampusId?: string | null;
}) {
  const { user, requireAuth } = useAuth();
  // Always initialize to "all" per StudentPulseDes.md Part 2.
  const [activeTab, setActiveTab] = useState<string>(DEFAULT_FEED_TAB);
  const [feedback, setFeedback] = useState<string | null>(null);

  const feedTabs = homeCampusId
    ? [
        { id: "all", label: "All" },
        { id: "my-campus", label: "My campus" },
        ...CAMPUSES.map((c) => ({ id: c.id, label: c.label })),
      ]
    : FEED_TABS;

  const visibleCards =
    activeTab === "all"
      ? SAMPLE_CARDS
      : activeTab === "my-campus"
        ? SAMPLE_CARDS.filter((card) => card.campusId === homeCampusId)
        : SAMPLE_CARDS.filter((card) => card.campusId === activeTab);

  const handleInteraction = (actionLabel: string) => {
    setFeedback(null);
    if (!requireAuth(actionLabel)) return;
    setFeedback(`Signed in as ${user?.email}. The "${actionLabel}" feature arrives in Steps 4–5.`);
  };

  return (
    <div>
      {/* Today bar (placeholder counts until Steps 4 and 7) */}
      <div className="bg-[var(--surface-info)] px-4 py-2 text-[12px] text-[var(--text)]">
        Today: Notices, events, and campus fare range appear here in Steps 4 and 7.
      </div>

      {/* Campus text tabs with sea green underline on active tab */}
      <div
        role="tablist"
        aria-label="Filter feed by campus"
        className="flex overflow-x-auto border-b border-[var(--line)] px-2"
      >
        {feedTabs.map((tab) => {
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

      {/* Quick Post action bar to test guest login prompt */}
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
        <span className="text-[12px] text-[var(--text-soft)]">
          {user ? `Viewing as ${user.email}` : "Reading as guest"}
        </span>
        <button
          type="button"
          onClick={() => handleInteraction("post")}
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
        >
          New post
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          className="mx-4 mt-3 rounded-[8px] bg-[var(--brand-accent-tint)] px-3 py-2 text-[12px] text-[var(--brand-accent-text)]"
        >
          {feedback}
        </div>
      ) : null}

      {/* Placeholder cards */}
      {visibleCards.length === 0 ? (
        <EmptyState
          title="No posts yet"
          description="Updates for this campus will appear here once posting is built in Step 4."
        />
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {visibleCards.map((card) => (
            <li key={card.id} className="px-4 py-4">
              <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: card.dotColorVar }}
                    aria-hidden="true"
                  />
                  <span className="text-[var(--text)]">{card.campusLabel}</span>
                  <span
                    className={
                      card.type === "Notice"
                        ? "font-medium text-[var(--status-urgent)]"
                        : "text-[var(--text-soft)]"
                    }
                  >
                    {card.type}
                  </span>
                </span>
                <span>{card.age}</span>
              </div>

              <p className="mt-2 text-[15px] text-[var(--text)]">{card.summary}</p>

              {card.type === "Notice" ? (
                <p className="mt-2 text-[12px] text-[var(--text-soft)]">
                  Unverified · confirm with your department
                </p>
              ) : null}

              {card.type === "Lost" && !user ? (
                <button
                  type="button"
                  onClick={() => handleInteraction("view photos")}
                  className="mt-3 flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--surface-info)] px-3 text-[12px] font-medium text-[var(--text)]"
                >
                  Log in to view photo
                </button>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center gap-1">
                {(["comment", "save", "share", "vote", "follow", "report"] as const).map(
                  (action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => handleInteraction(action)}
                      className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] px-2 text-[12px] text-[var(--text-soft)] hover:bg-[var(--surface-info)] hover:text-[var(--text)]"
                    >
                      {action.charAt(0).toUpperCase() + action.slice(1)}
                    </button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
