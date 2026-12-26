"use client";

import Link from "next/link";
import {
  formatNarrowedLine,
  formatPostAge,
  getCampusDisplay,
  getPostTypeLabel,
} from "../feed-utils";
import type { FeedPost } from "../types";
import { NoticeVoteBar } from "./NoticeVoteBar";

/**
 * Compact flat post card (StudentPulseDes.md Part 2 & Part 7):
 * - Small campus colour dot + plain text name
 * - Post type as plain text (Notice in red #B4261E)
 * - Post age (posts never auto-expire)
 * - One optional narrowed audience line (e.g. "Computer Science · 200L")
 * - No filled pills
 * - Notice posts show "Unverified · confirm with your department"
 */
export function PostCard({
  post,
  isLoggedIn,
  homeCampusId = null,
  isPreview = false,
  onGuestPrompt,
}: {
  post: FeedPost;
  isLoggedIn: boolean;
  homeCampusId?: string | null;
  isPreview?: boolean;
  onGuestPrompt?: (actionLabel: string) => void;
}) {
  const primaryCampusId = post.isAllCampuses
    ? null
    : post.audienceCampuses[0] ?? post.whereCampusId;
  const campus = getCampusDisplay(primaryCampusId);
  const typeLabel = getPostTypeLabel(post.type);
  const narrowed = formatNarrowedLine(post);
  const age = formatPostAge(post.createdAt);
  const extraCampusCount =
    !post.isAllCampuses && post.audienceCampuses.length > 1
      ? post.audienceCampuses.length - 1
      : 0;

  const content = (
    <article className="px-4 py-4">
      {/* Meta row: campus dot + name, plain-text post type, age */}
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: campus.dotColorVar }}
              aria-hidden="true"
            />
            <span>
              {campus.label}
              {extraCampusCount > 0 ? ` +${extraCampusCount}` : ""}
            </span>
          </span>
          <span
            className={
              post.type === "notice"
                ? "font-medium text-[var(--status-urgent)]"
                : "text-[var(--text-soft)]"
            }
          >
            {post.type === "lost" && post.lostKind === "found"
              ? "Found"
              : typeLabel}
          </span>
        </div>
        <span className="shrink-0">{age}</span>
      </div>

      {/* Narrowed audience line (shown only when narrowed) */}
      {narrowed ? (
        <p className="mt-1 text-[12px] text-[var(--text-soft)]">{narrowed}</p>
      ) : null}

      {/* Body text */}
      <p className="mt-2 whitespace-pre-line text-[15px] leading-snug text-[var(--text)]">
        {post.body}
      </p>

      {/* Event details */}
      {post.type === "event" && (post.eventDate || post.eventVenue) ? (
        <p className="mt-2 text-[12px] text-[var(--text-soft)]">
          {[
            post.eventDate
              ? post.eventEndDate
                ? `${post.eventDate} – ${post.eventEndDate}`
                : post.eventDate
              : null,
            post.eventTime,
            post.eventVenue,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}

      {/* Lost / Found details */}
      {post.type === "lost" && (post.whereSpot || post.lostDate || post.whereCampusId) ? (
        <p className="mt-2 text-[12px] text-[var(--text-soft)]">
          {[
            post.whereCampusId ? getCampusDisplay(post.whereCampusId).label : null,
            post.whereSpot,
            post.lostDate,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}

      {/* Deal "Where" location */}
      {post.type === "deal" && (post.whereSpot || post.whereCampusId) ? (
        <p className="mt-2 text-[12px] text-[var(--text-soft)]">
          {[
            post.whereCampusId ? getCampusDisplay(post.whereCampusId).label : null,
            post.whereSpot,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}

      {/* Photo placeholder for guests (layout does not jump) */}
      {post.hasPhoto && !isLoggedIn ? (
        <div
          className="mt-3 flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--surface-info)] px-3 text-[12px] font-medium text-[var(--text)]"
        >
          Log in to view photo
        </div>
      ) : null}

      {/* Notice verification disclaimer line shown inside composer preview */}
      {isPreview && post.type === "notice" ? (
        <p className="mt-2 text-[12px] text-[var(--text-soft)]">
          Unverified · confirm with your department
        </p>
      ) : null}
    </article>
  );

  if (isPreview) {
    return (
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)]">
        {content}
      </div>
    );
  }

  return (
    <div className="hover:bg-[var(--surface-info)]/40">
      <Link href={`/posts/${post.id}`} className="block">
        {content}
      </Link>
      {post.type === "notice" ? (
        <div className="px-4 pb-3">
          <NoticeVoteBar
            postId={post.id}
            authorId={post.authorId}
            isAllCampuses={post.isAllCampuses}
            audienceCampuses={post.audienceCampuses}
            homeCampusId={homeCampusId}
            initialConfirmCount={post.confirmCount ?? 0}
            initialDisputeCount={post.disputeCount ?? 0}
            initialMyVote={post.myVote ?? null}
          />
        </div>
      ) : null}
      {post.lostContact && !isLoggedIn && onGuestPrompt ? (
        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={() => onGuestPrompt("view contact")}
            className="inline-flex min-h-[44px] cursor-pointer items-center text-[12px] font-medium text-[var(--brand-primary)] underline"
          >
            Log in to see contact details
          </button>
        </div>
      ) : null}
    </div>
  );
}
