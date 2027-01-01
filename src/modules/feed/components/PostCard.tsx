"use client";

import Link from "next/link";
import { ShareButton } from "@/modules/core/components/ShareButton";
import { YarnInlineButton } from "@/modules/messages/components/YarnEntryPoints";
import {
  formatNarrowedLine,
  formatPostAge,
  getCampusDisplay,
} from "../feed-utils";
import type { FeedPost } from "../types";
import { isNoticeDisputed } from "../votes-utils";
import { NoticeVoteBar } from "./NoticeVoteBar";

function CampusDotLabel({
  campusLabel,
  dotColorVar,
  extraCount,
}: {
  campusLabel: string;
  dotColorVar: string;
  extraCount: number;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--text-soft)]">
      <span
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: dotColorVar }}
        aria-hidden="true"
      />
      <span className="truncate">
        {campusLabel}
        {extraCount > 0 ? ` +${extraCount}` : ""}
      </span>
    </span>
  );
}

function GuestPhotoPlaceholder() {
  return (
    <div className="mt-3 flex min-h-[44px] items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--surface-info)] px-3 text-[13px] font-medium text-[var(--text)]">
      Log in to view photo
    </div>
  );
}

export function FeedPhotoGrid({
  photoUrls,
  compact = false,
}: {
  photoUrls: string[];
  compact?: boolean;
}) {
  const safeUrls = photoUrls.filter((u) => /^https?:\/\//i.test(u));
  if (safeUrls.length === 0) return null;

  const gridClass =
    safeUrls.length === 1
      ? "grid-cols-1"
      : safeUrls.length === 2
        ? "grid-cols-2"
        : "grid-cols-3";

  return (
    <div className={`mt-3 grid gap-2 ${gridClass}`}>
      {safeUrls.slice(0, 3).map((url, idx) => (
        <div
          key={`${url.slice(0, 48)}-${idx}`}
          className="overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--surface-muted)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={`Post photo ${idx + 1}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            className={`w-full object-cover ${compact ? "aspect-[4/3] max-h-60" : "aspect-[4/3] max-h-80"}`}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Distinct campus-editorial feed layouts by content type (Phase 3):
 * - Notice: left accent rule + soft notice/disputed surface + Confirm/Dispute bar
 * - Event: structured date/time/venue bulletin strip
 * - Deal: clean green-labelled campus listing with location
 * - Lost & Found: utility alert block with location, date, and real author
 * - Other (general discussion): hides the "Other" label, highlights real author
 * Never invents titles, authors, comments, votes, or counts.
 */
export function PostCard({
  post,
  isLoggedIn,
  homeCampusId = null,
  yarnEnabled = false,
  isPreview = false,
  onGuestPrompt,
}: {
  post: FeedPost;
  isLoggedIn: boolean;
  homeCampusId?: string | null;
  yarnEnabled?: boolean;
  isPreview?: boolean;
  onGuestPrompt?: (actionLabel: string) => void;
}) {
  const primaryCampusId = post.isAllCampuses
    ? null
    : post.audienceCampuses[0] ?? post.whereCampusId;
  const campus = getCampusDisplay(primaryCampusId);
  const narrowed = formatNarrowedLine(post);
  const age = formatPostAge(post.createdAt);
  const extraCampusCount =
    !post.isAllCampuses && post.audienceCampuses.length > 1
      ? post.audienceCampuses.length - 1
      : 0;
  const authorLabel = post.authorName?.trim() || null;

  const isNotice = post.type === "notice";
  const isEvent = post.type === "event";
  const isDeal = post.type === "deal";
  const isLost = post.type === "lost";
  const isFound = isLost && post.lostKind === "found";
  const disputed = isNotice && isNoticeDisputed(post.confirmCount ?? 0, post.disputeCount ?? 0);

  const eventSummary = [
    post.eventDate
      ? post.eventEndDate
        ? `${post.eventDate} – ${post.eventEndDate}`
        : post.eventDate
      : null,
    post.eventTime,
    post.eventVenue,
  ]
    .filter(Boolean)
    .join(" · ");

  const lostLocation = [
    post.whereCampusId ? getCampusDisplay(post.whereCampusId).label : null,
    post.whereSpot,
    post.lostDate,
  ]
    .filter(Boolean)
    .join(" · ");

  const dealLocation = [
    post.whereCampusId ? getCampusDisplay(post.whereCampusId).label : null,
    post.whereSpot,
  ]
    .filter(Boolean)
    .join(" · ");

  const wrapperClasses = isNotice
    ? disputed
      ? "border-l-[3px] border-l-[var(--status-pending)] bg-[var(--surface-pending-soft)]"
      : "border-l-[3px] border-l-[var(--status-urgent)] bg-[var(--surface-notice)]"
    : isLost
      ? isFound
        ? "border-l-[3px] border-l-[var(--brand-accent)] bg-[var(--bg)]"
        : "border-l-[3px] border-l-[var(--campus-presco)] bg-[var(--bg)]"
      : "bg-[var(--bg)]";

  const articleContent = (
    <article className="px-4 py-4 sm:px-5 sm:py-5">
      {/* Type-specific top metadata header */}
      {post.type === "other" ? (
        /* General discussion: hide "Other" label; lead with real author */
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {authorLabel ? (
              <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
                <Link
                  href={`/users/${post.authorId}`}
                  onClick={(e) => e.stopPropagation()}
                  className="truncate text-[14px] font-semibold text-[var(--text)] hover:underline focus-visible:outline-offset-2"
                >
                  {authorLabel}
                </Link>
                <YarnInlineButton
                  targetUserId={post.authorId}
                  targetDisplayName={authorLabel}
                  yarnEnabled={yarnEnabled}
                  isPreview={isPreview}
                />
              </span>
            ) : null}
            <CampusDotLabel
              campusLabel={campus.label}
              dotColorVar={campus.dotColorVar}
              extraCount={extraCampusCount}
            />
          </div>
          <span className="shrink-0 text-[13px] tabular-nums text-[var(--text-soft)]">
            {age}
          </span>
        </div>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={`shrink-0 text-[13px] font-semibold ${
                isNotice
                  ? disputed
                    ? "text-[var(--status-pending)]"
                    : "text-[var(--status-urgent)]"
                  : isEvent
                    ? "text-[var(--brand-primary)]"
                    : isDeal
                      ? "text-[var(--brand-accent-text)]"
                      : isFound
                        ? "text-[var(--brand-accent-text)]"
                        : "text-[var(--status-pending)]"
              }`}
            >
              {isNotice
                ? "Notice"
                : isEvent
                  ? "Event"
                  : isDeal
                    ? "Deal"
                    : isFound
                      ? "Found"
                      : "Lost"}
            </span>
            <CampusDotLabel
              campusLabel={campus.label}
              dotColorVar={campus.dotColorVar}
              extraCount={extraCampusCount}
            />
          </div>
          <span className="shrink-0 text-[13px] tabular-nums text-[var(--text-soft)]">
            {age}
          </span>
        </div>
      )}

      {/* Optional narrowed audience line (faculty/dept/level) */}
      {narrowed ? (
        <p className="mt-1 text-[13px] text-[var(--text-soft)]">{narrowed}</p>
      ) : null}

      {/* Submitted body text verbatim (16px editorial scale, no invented title) */}
      <p className="mt-2.5 whitespace-pre-line break-words text-[16px] leading-[1.55] text-[var(--text)]">
        {post.body}
      </p>

      {/* Event detail bulletin strip */}
      {isEvent && eventSummary ? (
        <div className="mt-3 flex items-start gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--surface-info)] px-3 py-2 text-[13px] font-medium text-[var(--text)]">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--brand-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span className="min-w-0 break-words leading-snug">{eventSummary}</span>
        </div>
      ) : null}

      {/* Lost / Found structured location & author strip */}
      {isLost && (lostLocation || authorLabel) ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface-muted)] px-3 py-2 text-[13px] text-[var(--text-soft)]">
          {lostLocation ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text)]">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="shrink-0 text-[var(--text-soft)]"
              >
                <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
                <circle cx="12" cy="10" r="2.5" />
              </svg>
              <span className="break-words">{lostLocation}</span>
            </span>
          ) : null}
          {authorLabel ? (
            <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
              <span>By {authorLabel}</span>
              <YarnInlineButton
                targetUserId={post.authorId}
                targetDisplayName={authorLabel}
                yarnEnabled={yarnEnabled}
                isPreview={isPreview}
              />
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Deal location & author line */}
      {isDeal && (dealLocation || authorLabel) ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--text-soft)]">
          {dealLocation ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text)]">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="shrink-0 text-[var(--brand-accent-text)]"
              >
                <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
                <circle cx="12" cy="10" r="2.5" />
              </svg>
              <span className="break-words">{dealLocation}</span>
            </span>
          ) : null}
          {authorLabel ? (
            <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
              <span>Shared by {authorLabel}</span>
              <YarnInlineButton
                targetUserId={post.authorId}
                targetDisplayName={authorLabel}
                yarnEnabled={yarnEnabled}
                isPreview={isPreview}
              />
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Event author footnote */}
      {isEvent && authorLabel ? (
        <p className="mt-2.5 flex flex-wrap items-center gap-x-1 text-[13px] text-[var(--text-soft)]">
          <span>Posted by {authorLabel}</span>
          <YarnInlineButton
            targetUserId={post.authorId}
            targetDisplayName={authorLabel}
            yarnEnabled={yarnEnabled}
            isPreview={isPreview}
          />
        </p>
      ) : null}

      {/* Notice author + Yarn button (shown when Yarn is ON so every post has it after the author name) */}
      {isNotice && yarnEnabled && authorLabel ? (
        <p className="mt-2.5 flex flex-wrap items-center gap-x-1 text-[13px] text-[var(--text-soft)]">
          <span>Posted by {authorLabel}</span>
          <YarnInlineButton
            targetUserId={post.authorId}
            targetDisplayName={authorLabel}
            yarnEnabled={yarnEnabled}
            isPreview={isPreview}
          />
        </p>
      ) : null}

      {/* Discussion quiet affordance (no fake reply count) */}
      {post.type === "other" && !isPreview ? (
        <p className="mt-2.5 text-[13px] font-medium text-[var(--brand-primary)]">
          View discussion →
        </p>
      ) : null}

      {/* Photos: signed URLs for signed-in students; placeholder for guests */}
      {post.hasPhoto && !isLoggedIn ? (
        <GuestPhotoPlaceholder />
      ) : isLoggedIn && post.photoUrls && post.photoUrls.length > 0 ? (
        <FeedPhotoGrid photoUrls={post.photoUrls} compact />
      ) : post.hasPhoto && isLoggedIn && isPreview ? (
        <div className="mt-3 flex min-h-[44px] items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--surface-info)] px-3 text-[12px] text-[var(--text-soft)]">
          Photo will upload when published
        </div>
      ) : null}

      {/* Notice verification disclaimer line shown inside composer preview */}
      {isPreview && isNotice ? (
        <p className="mt-3 text-[13px] text-[var(--text-soft)]">
          Unverified · confirm with your department
        </p>
      ) : null}
    </article>
  );

  if (isPreview) {
    return (
      <div className={`overflow-hidden rounded-[12px] border border-[var(--line)] ${wrapperClasses}`}>
        {articleContent}
      </div>
    );
  }

  return (
    <div className={`transition-colors ${wrapperClasses}`}>
      <div className="relative">
        <Link
          href={`/posts/${post.id}`}
          aria-label={`Open post${authorLabel ? ` by ${authorLabel}` : ""}: ${post.body.slice(0, 80)}`}
          className="absolute inset-0 z-0 transition-colors hover:bg-[var(--surface-info)]/40 focus-visible:outline-offset-[-2px]"
        />
        <div className="pointer-events-none relative z-10">{articleContent}</div>
      </div>

      {isNotice ? (
        <div className="px-4 pb-4 sm:px-5">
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
        <div className="px-4 pb-2 sm:px-5">
          <button
            type="button"
            onClick={() => onGuestPrompt("view contact")}
            className="inline-flex min-h-[44px] cursor-pointer items-center text-[13px] font-medium text-[var(--brand-primary)] underline"
          >
            Log in to see contact details
          </button>
        </div>
      ) : null}

      <div className="flex justify-end px-3 pb-2 sm:px-4">
        <ShareButton
          compact
          path={`/posts/${post.id}`}
          title={isNotice ? "StudentPulse Notice" : isEvent ? "StudentPulse Event" : isDeal ? "StudentPulse Deal" : isLost ? (isFound ? "StudentPulse Found" : "StudentPulse Lost") : "StudentPulse Post"}
          text={post.body}
        />
      </div>
    </div>
  );
}
