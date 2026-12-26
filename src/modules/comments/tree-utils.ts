import type { CommentNode, CommentRecord } from "./types";

/**
 * Builds a nested comment tree from flat records, ignoring soft-deleted and
 * report-hidden comments.
 */
export function buildCommentTree(
  records: readonly CommentRecord[],
  rootParentId: string | null = null
): CommentNode[] {
  const active = records.filter((c) => !c.removedAt && !c.isHiddenByReports);
  const byParent = new Map<string | null, CommentRecord[]>();

  for (const item of active) {
    const key = item.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(item);
    byParent.set(key, list);
  }

  for (const list of byParent.values()) {
    list.sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }

  const attach = (parentId: string | null): CommentNode[] => {
    const children = byParent.get(parentId) ?? [];
    return children.map((child) => ({
      ...child,
      replies: attach(child.id),
    }));
  };

  return attach(rootParentId);
}

/**
 * Counts active comments hidden by the post author so the corner
 * "show hidden (n)" link stays accurate for every viewer (including guests).
 */
export function countHiddenByPoster(records: readonly CommentRecord[]): number {
  return records.filter(
    (c) => !c.removedAt && !c.isHiddenByReports && c.hiddenByPoster
  ).length;
}

/**
 * Counts total descendants under a comment node (used on "Continue thread").
 */
export function countDescendants(node: CommentNode): number {
  let total = node.replies.length;
  for (const child of node.replies) {
    total += countDescendants(child);
  }
  return total;
}

export function validateCommentBody(raw: string):
  | { ok: true; body: string }
  | { ok: false; message: string } {
  const body = raw.trim();
  if (!body) {
    return { ok: false, message: "Write a comment before posting." };
  }
  if (body.length > 500) {
    return { ok: false, message: "Keep comments within 500 characters." };
  }
  return { ok: true, body };
}
