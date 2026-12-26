/**
 * Types owned by the comments module.
 * Mirrors comments_comments in supabase/migrations/0004_comments_reports.sql.
 */

export const MAX_COMMENT_LENGTH = 500;

export interface CommentRecord {
  id: string;
  postId: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  hiddenByPoster: boolean;
  reportCount: number;
  isHiddenByReports: boolean;
  removedAt: string | null;
  createdAt: string;
}

export interface CommentNode extends CommentRecord {
  replies: CommentNode[];
}
