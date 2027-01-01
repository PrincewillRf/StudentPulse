"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useMemo, useState } from "react";
import { io } from "next/cache";
import { useAuth } from "@/modules/core/auth-context";
import { ShareButton } from "@/modules/core/components/ShareButton";
import { YarnInlineButton } from "@/modules/messages/components/YarnEntryPoints";
import { ReportDialog } from "@/modules/reports/components/ReportDialog";
import { deleteOwnPostAction, editOwnPostAction } from "../feed-actions";
import {
  formatNarrowedLine,
  formatPostAge,
  formatVisibilitySummary,
  getCampusDisplay,
  getPostEditWindowStatus,
  getPostTypeLabel,
} from "../feed-utils";
import { loadPreviewPosts, savePreviewPosts } from "../preview-store";
import { MAX_POST_BODY_LENGTH, type FeedPost } from "../types";
import { NoticeVoteBar } from "./NoticeVoteBar";
import { FeedPhotoGrid } from "./PostCard";

/**
 * Full post detail screen.
 * Authors can edit or soft-delete their own post (remains visible to admins
 * for 14 days and moderators for 21 days).
 */
export function PostDetailView({
  postId,
  serverPost,
  homeCampusId = null,
  yarnEnabled = false,
  commentsSlot,
  followSlot,
}: {
  postId: string;
  serverPost: FeedPost | null;
  homeCampusId?: string | null;
  yarnEnabled?: boolean;
  commentsSlot?: React.ReactNode;
  followSlot?: React.ReactNode;
}) {
  use(io());
  const router = useRouter();
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const initialPost = useMemo(() => {
    if (isSupabaseReady) return serverPost;
    return loadPreviewPosts().find((p) => p.id === postId && !p.removedAt) ?? null;
  }, [isSupabaseReady, serverPost, postId]);

  const [post, setPost] = useState<FeedPost | null>(initialPost);
  const [isEditing, setIsEditing] = useState(false);
  const [editBody, setEditBody] = useState(initialPost?.body ?? "");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  if (!post || post.removedAt) {
    return (
      <div className="px-4 py-12 text-center">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Post not found
        </h1>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          This post may have been deleted or hidden.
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

  const isAuthor = isPreview
    ? post.authorId === "preview-user"
    : Boolean(user && user.id === post.authorId);
  const editWindow = getPostEditWindowStatus(post.createdAt);
  const isLoggedIn = Boolean(user);
  const campus = getCampusDisplay(
    post.isAllCampuses ? null : post.audienceCampuses[0] ?? post.whereCampusId
  );
  const narrowed = formatNarrowedLine(post);

  const handleSaveEdit = async () => {
    if (!editWindow.canEdit) {
      setIsEditing(false);
      setStatusMessage("Posts can only be edited within 30 minutes of creation.");
      return;
    }
    const trimmed = editBody.trim();
    if (!trimmed || trimmed.length > MAX_POST_BODY_LENGTH) {
      setStatusMessage("Post text must be between 1 and 500 characters.");
      return;
    }

    setIsBusy(true);
    try {
      if (isPreview) {
        const all = loadPreviewPosts().map((p) =>
          p.id === post.id
            ? { ...p, body: trimmed, updatedAt: new Date().toISOString() }
            : p
        );
        savePreviewPosts(all);
        setPost({ ...post, body: trimmed, updatedAt: new Date().toISOString() });
        setIsEditing(false);
        setStatusMessage("Post updated in preview mode.");
        return;
      }

      const res = await editOwnPostAction({ postId: post.id, body: trimmed });
      if (!res.ok) {
        setStatusMessage(res.message);
        return;
      }
      setPost({ ...post, body: trimmed, updatedAt: new Date().toISOString() });
      setIsEditing(false);
      setStatusMessage("Post updated.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async () => {
    setIsBusy(true);
    try {
      if (isPreview) {
        const all = loadPreviewPosts().map((p) =>
          p.id === post.id
            ? {
                ...p,
                removedAt: new Date().toISOString(),
                removalSource: "author_delete" as const,
              }
            : p
        );
        savePreviewPosts(all);
        router.push("/");
        return;
      }

      const res = await deleteOwnPostAction(post.id);
      if (!res.ok) {
        setStatusMessage(res.message);
        setConfirmDelete(false);
        return;
      }
      router.push("/");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="px-4 py-6">
      <Link
        href="/"
        className="inline-flex min-h-[44px] items-center text-[15px] text-[var(--brand-primary)] underline"
      >
        ← Back to feed
      </Link>

      {statusMessage ? (
        <div role="status" className="mt-3 rounded-[8px] bg-[var(--brand-accent-tint)] px-3 py-2 text-[15px] text-[var(--brand-accent-text)]">
          {statusMessage}
        </div>
      ) : null}

      <article className="mt-3 space-y-3 border-b border-[var(--line)] pb-6">
        <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: campus.dotColorVar }}
                aria-hidden="true"
              />
              {campus.label}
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
                : getPostTypeLabel(post.type)}
            </span>
            <span className="inline-flex flex-wrap items-center gap-x-1">
              <span>by {post.authorName}</span>
              <YarnInlineButton
                targetUserId={post.authorId}
                targetDisplayName={post.authorName}
                yarnEnabled={yarnEnabled}
                isPreview={isPreview}
              />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {followSlot}
            {!isPreview ? (
              <ShareButton
                compact
                path={`/posts/${post.id}`}
                title={`StudentPulse ${getPostTypeLabel(post.type)}`}
                text={post.body}
              />
            ) : null}
            <span className="shrink-0">{formatPostAge(post.createdAt)}</span>
            {!isAuthor ? (
              <div className="relative">
                <button
                  type="button"
                  aria-label="More options"
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMoreMenuOpen((prev) => !prev)}
                  className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-soft)] hover:bg-[var(--surface-info)] hover:text-[var(--text)]"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </button>
                {moreMenuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 z-20 mt-1 w-40 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] py-1"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        if (!isPreview && !user) {
                          openLoginPrompt("report");
                          return;
                        }
                        setReportOpen(true);
                      }}
                      className="flex min-h-[44px] w-full cursor-pointer items-center px-3 text-left text-[15px] text-[var(--status-urgent)] hover:bg-[var(--surface-info)]"
                    >
                      Report post
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {narrowed ? (
          <p className="text-[12px] text-[var(--text-soft)]">{narrowed}</p>
        ) : null}

        {isEditing ? (
          <div className="space-y-3">
            <textarea
              rows={4}
              maxLength={MAX_POST_BODY_LENGTH}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px] text-[var(--text)]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSaveEdit}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
              >
                Save changes
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditBody(post.body);
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--text)]">
            {post.body}
          </p>
        )}

        <p className="text-[12px] text-[var(--text-soft)]">
          For:{" "}
          {formatVisibilitySummary({
            isAllCampuses: post.isAllCampuses,
            audienceCampuses: post.audienceCampuses,
            narrowFacultyName: post.narrowFacultyName,
            narrowDepartmentName: post.narrowDepartmentName,
            narrowLevels: post.narrowLevels,
          })}
        </p>

        {post.type === "event" && (post.eventDate || post.eventVenue) ? (
          <p className="text-[15px] text-[var(--text-soft)]">
            Event: {[post.eventDate, post.eventTime, post.eventVenue].filter(Boolean).join(" · ")}
          </p>
        ) : null}

        {post.type === "lost" && post.lostContact ? (
          isLoggedIn || isPreview ? (
            <p className="rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[15px] text-[var(--text)]">
              <strong>Contact:</strong> {post.lostContact}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => openLoginPrompt("view contact")}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--surface-info)] px-3 text-[12px] font-medium text-[var(--text)]"
            >
              Log in to view Lost/Found contact
            </button>
          )
        ) : null}

        {post.hasPhoto && !isLoggedIn ? (
          <div className="flex min-h-[80px] items-center justify-center rounded-[8px] bg-[var(--surface-info)] text-[12px] font-medium text-[var(--text)]">
            Log in to view photo
          </div>
        ) : isLoggedIn && post.photoUrls && post.photoUrls.length > 0 ? (
          <FeedPhotoGrid photoUrls={post.photoUrls} />
        ) : null}

        {post.type === "notice" ? (
          <div className="pt-1">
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

        {isAuthor && !isEditing ? (
          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              {editWindow.canEdit ? (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
                >
                  Edit post
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--status-urgent)]"
              >
                Delete post
              </button>
            </div>
            <p className="text-[12px] text-[var(--text-soft)]">
              {editWindow.label}
            </p>
          </div>
        ) : null}
      </article>

      {commentsSlot ?? (
        <section className="py-6">
          <h2 className="text-[16px] font-semibold text-[var(--text)]">Comments</h2>
          <p className="mt-2 text-[15px] text-[var(--text-soft)]">
            No comments available.
          </p>
        </section>
      )}

      <ReportDialog
        isOpen={reportOpen}
        targetType="post"
        targetId={post.id}
        campusId={post.audienceCampuses[0] ?? post.whereCampusId}
        onClose={() => setReportOpen(false)}
      />

      {confirmDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-post-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-post-title" className="text-[18px] font-semibold text-[var(--status-urgent)]">
              Delete this post?
            </h2>
            <p className="mt-2 text-[15px] text-[var(--text-soft)]">
              This removes the post from the student feed. Deleted posts stay
              visible to admins for 14 days and moderators for 21 days for safety.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleDelete}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
              >
                {isBusy ? "Deleting..." : "Yes, delete post"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
