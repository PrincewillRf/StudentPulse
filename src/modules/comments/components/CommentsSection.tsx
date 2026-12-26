"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { ReportDialog } from "@/modules/reports/components/ReportDialog";
import {
  createCommentAction,
  deleteOwnCommentAction,
  toggleHideCommentByPosterAction,
} from "../comments-actions";
import { loadPreviewComments, savePreviewComments } from "../preview-store";
import {
  buildCommentTree,
  countDescendants,
  countHiddenByPoster,
  validateCommentBody,
} from "../tree-utils";
import { MAX_COMMENT_LENGTH, type CommentNode, type CommentRecord } from "../types";

/**
 * Two-level nested comments section:
 * - Level 0 (top-level comments) + Level 1 (replies).
 * - Anything deeper opens on /posts/[id]/thread/[commentId] via "Continue thread".
 * - Poster can HIDE comments on their post (never delete them).
 * - Small "show hidden (n)" link (44px tap area) reveals them for ANY viewer, guests included.
 * - Comment author can soft-delete own comment.
 * - Anyone logged in can report a comment (3 reports auto-hide).
 */
export function CommentsSection({
  postId,
  postAuthorId,
  postCampusId = null,
  serverComments,
  rootCommentId = null,
}: {
  postId: string;
  postAuthorId: string;
  postCampusId?: string | null;
  serverComments: CommentRecord[];
  rootCommentId?: string | null;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const initialList = useMemo(() => {
    if (isSupabaseReady) return serverComments;
    return loadPreviewComments().filter((c) => c.postId === postId);
  }, [isSupabaseReady, serverComments, postId]);

  const [comments, setComments] = useState<CommentRecord[]>(initialList);
  const [showHidden, setShowHidden] = useState(false);
  const [newBody, setNewBody] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(rootCommentId);
  const [replyBody, setReplyBody] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);

  const currentUserId = isPreview ? "preview-user" : user?.id ?? null;
  const isPostAuthor = Boolean(currentUserId && currentUserId === postAuthorId);

  const hiddenCount = useMemo(() => countHiddenByPoster(comments), [comments]);
  const visiblePool = useMemo(
    () =>
      showHidden
        ? comments
        : comments.filter((c) => !c.hiddenByPoster),
    [comments, showHidden]
  );

  const tree = useMemo(
    () => buildCommentTree(visiblePool, rootCommentId),
    [visiblePool, rootCommentId]
  );

  const persistPreviewUpdate = (updater: (all: CommentRecord[]) => CommentRecord[]) => {
    const updatedAll = updater(loadPreviewComments());
    savePreviewComments(updatedAll);
    setComments(updatedAll.filter((c) => c.postId === postId));
  };

  const handleSubmitComment = async (
    bodyText: string,
    parentId: string | null,
    resetInput: () => void
  ) => {
    setErrorMsg(null);
    if (!isPreview && !user) {
      openLoginPrompt("comment");
      return;
    }

    const check = validateCommentBody(bodyText);
    if (!check.ok) {
      setErrorMsg(check.message);
      return;
    }

    setIsSubmitting(true);
    try {
      if (isPreview) {
        const created: CommentRecord = {
          id: `cmt-prev-${Date.now()}`,
          postId,
          parentId,
          authorId: "preview-user",
          authorName: "Preview Student",
          body: check.body,
          hiddenByPoster: false,
          reportCount: 0,
          isHiddenByReports: false,
          removedAt: null,
          createdAt: new Date().toISOString(),
        };
        persistPreviewUpdate((all) => [...all, created]);
        resetInput();
        return;
      }

      const res = await createCommentAction({
        postId,
        parentId,
        body: check.body,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setComments((prev) => [
        ...prev,
        {
          id: res.commentId,
          postId,
          parentId,
          authorId: user!.id,
          authorName: "You",
          body: check.body,
          hiddenByPoster: false,
          reportCount: 0,
          isHiddenByReports: false,
          removedAt: null,
          createdAt: new Date().toISOString(),
        },
      ]);
      resetInput();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleHide = async (comment: CommentRecord) => {
    const nextHidden = !comment.hiddenByPoster;
    if (isPreview) {
      persistPreviewUpdate((all) =>
        all.map((c) =>
          c.id === comment.id ? { ...c, hiddenByPoster: nextHidden } : c
        )
      );
      return;
    }

    const res = await toggleHideCommentByPosterAction({
      commentId: comment.id,
      postId,
      hidden: nextHidden,
    });
    if (res.ok) {
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, hiddenByPoster: nextHidden } : c
        )
      );
    } else {
      setErrorMsg(res.message);
    }
  };

  const handleDeleteOwn = async (comment: CommentRecord) => {
    if (isPreview) {
      persistPreviewUpdate((all) =>
        all.map((c) =>
          c.id === comment.id
            ? { ...c, removedAt: new Date().toISOString() }
            : c
        )
      );
      return;
    }

    const res = await deleteOwnCommentAction({
      commentId: comment.id,
      postId,
    });
    if (res.ok) {
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, removedAt: new Date().toISOString() }
            : c
        )
      );
    } else {
      setErrorMsg(res.message);
    }
  };

  const renderComment = (node: CommentNode, depth: number) => {
    const isCommentAuthor = Boolean(currentUserId && currentUserId === node.authorId);
    const deeperCount = countDescendants(node);

    return (
      <li
        key={node.id}
        className={`${depth > 0 ? "ml-5 border-l border-[var(--line)] pl-3" : ""} py-3`}
      >
        <div
          className={
            node.hiddenByPoster
              ? "rounded-[8px] bg-[var(--surface-info)] px-3 py-2"
              : ""
          }
        >
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
            <span className="font-medium text-[var(--text)]">
              {node.authorName}
              {node.hiddenByPoster ? (
                <span className="ml-2 font-normal text-[var(--status-pending)]">
                  Hidden by poster
                </span>
              ) : null}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-line text-[15px] text-[var(--text)]">
            {node.body}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-1 text-[12px]">
            <button
              type="button"
              onClick={() => {
                if (!isPreview && !user) {
                  openLoginPrompt("reply");
                  return;
                }
                setReplyToId(replyToId === node.id ? null : node.id);
                setReplyBody("");
              }}
              className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[var(--text-soft)] hover:text-[var(--text)]"
            >
              Reply
            </button>

            {/* Poster can ONLY hide/unhide — never delete someone else's comment */}
            {isPostAuthor && !isCommentAuthor ? (
              <button
                type="button"
                onClick={() => handleToggleHide(node)}
                className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[var(--brand-primary)]"
              >
                {node.hiddenByPoster ? "Unhide" : "Hide"}
              </button>
            ) : null}

            {/* Comment's own author can delete it */}
            {isCommentAuthor ? (
              <button
                type="button"
                onClick={() => handleDeleteOwn(node)}
                className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[var(--status-urgent)]"
              >
                Delete
              </button>
            ) : null}

            {/* Report button */}
            {!isCommentAuthor ? (
              <button
                type="button"
                onClick={() => {
                  if (!isPreview && !user) {
                    openLoginPrompt("report");
                    return;
                  }
                  setReportTargetId(node.id);
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[var(--text-soft)] hover:text-[var(--status-urgent)]"
              >
                Report
              </button>
            ) : null}
          </div>

          {replyToId === node.id && node.id !== rootCommentId ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitComment(replyBody, node.id, () => {
                  setReplyBody("");
                  setReplyToId(null);
                });
              }}
              className="mt-2 space-y-2"
            >
              <textarea
                rows={2}
                maxLength={MAX_COMMENT_LENGTH}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={`Reply to ${node.authorName}...`}
                className="block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px]"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
                >
                  Reply
                </button>
                <button
                  type="button"
                  onClick={() => setReplyToId(null)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px]"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </div>

        {/* Two levels deep max: depth 0 renders replies (depth 1); deeper links to Continue thread */}
        {node.replies.length > 0 ? (
          depth < 1 ? (
            <ul className="mt-1 divide-y divide-[var(--line)]/60">
              {node.replies.map((reply) => renderComment(reply, depth + 1))}
            </ul>
          ) : (
            <Link
              href={`/posts/${postId}/thread/${node.id}`}
              className="ml-5 mt-1 inline-flex min-h-[44px] items-center text-[12px] font-medium text-[var(--brand-primary)] underline"
            >
              Continue thread ({deeperCount}{" "}
              {deeperCount === 1 ? "reply" : "replies"}) →
            </Link>
          )
        ) : null}
      </li>
    );
  };

  return (
    <section className="py-6" aria-labelledby="comments-heading">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="comments-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          Comments
        </h2>

        {/* Small corner link with 44px tap area, visible to everyone including guests */}
        {hiddenCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowHidden((prev) => !prev)}
            className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[12px] text-[var(--text-soft)] underline hover:text-[var(--text)]"
          >
            {showHidden ? "hide hidden" : `show hidden (${hiddenCount})`}
          </button>
        ) : null}
      </div>

      {errorMsg ? (
        <p
          role="alert"
          className="mt-2 rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[12px] text-[var(--status-urgent)]"
        >
          {errorMsg}
        </p>
      ) : null}

      {/* Top-level composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmitComment(newBody, rootCommentId, () => setNewBody(""));
        }}
        className="mt-3 space-y-2"
      >
        <label htmlFor="new-comment-input" className="sr-only">
          Add a comment
        </label>
        <textarea
          id="new-comment-input"
          rows={2}
          maxLength={MAX_COMMENT_LENGTH}
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
          placeholder={
            !isPreview && !user ? "Log in to comment..." : "Write a comment..."
          }
          className="block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px]"
        />
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-[var(--text-soft)]">
            {newBody.length}/{MAX_COMMENT_LENGTH}
          </span>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
          >
            {isSubmitting ? "Posting..." : "Comment"}
          </button>
        </div>
      </form>

      {tree.length === 0 ? (
        <p className="mt-6 text-[15px] text-[var(--text-soft)]">
          No comments yet.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--line)]">
          {tree.map((node) => renderComment(node, 0))}
        </ul>
      )}

      <ReportDialog
        isOpen={reportTargetId !== null}
        targetType="comment"
        targetId={reportTargetId ?? ""}
        campusId={postCampusId}
        onClose={() => setReportTargetId(null)}
        onReported={({ autoHidden }) => {
          if (autoHidden && reportTargetId) {
            setComments((prev) =>
              prev.map((c) =>
                c.id === reportTargetId ? { ...c, isHiddenByReports: true } : c
              )
            );
            if (isPreview) {
              persistPreviewUpdate((all) =>
                all.map((c) =>
                  c.id === reportTargetId ? { ...c, isHiddenByReports: true } : c
                )
              );
            }
          }
        }}
      />
    </section>
  );
}
