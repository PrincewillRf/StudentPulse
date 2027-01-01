export const YARN_BRAND_NAME = "Yarn";
export const YARN_MAX_MESSAGE_LENGTH = 500;
export const YARN_DAILY_MESSAGE_LIMIT = 60;
export const YARN_RETENTION_HOURS = 24;

/** Polling cadence (ms). Kept conservative for low-bandwidth pilot devices. */
export const YARN_THREAD_POLL_INTERVAL_MS = 7000;
export const YARN_UNREAD_POLL_INTERVAL_MS = 20000;
export const YARN_HEADER_POLL_INTERVAL_MS = 30000;

export interface YarnRecipientOption {
  userId: string;
  displayName: string;
  homeCampusId: string;
}

export interface YarnThreadSummary {
  threadId: string;
  peerId: string;
  peerDisplayName: string;
  lastMessageBody: string | null;
  lastMessageAt: string;
  lastMessageExpiresAt: string | null;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
  hasOpenReportByMe: boolean;
}

export interface YarnMessageRecord {
  messageId: string;
  senderId: string;
  body: string;
  createdAt: string;
  expiresAt: string;
}

/** threadId -> unread incoming message count. */
export type YarnUnreadCounts = Record<string, number>;

export interface YarnUnreadState {
  total: number;
  counts: YarnUnreadCounts;
}

export interface ReportedYarnThreadRow {
  reportId: string;
  threadId: string;
  reporterName: string;
  reason: string;
  note: string | null;
  messageCount: number;
  createdAt: string;
}

export interface ModeratorYarnMessageRow {
  messageId: string;
  senderName: string;
  body: string;
  createdAt: string;
  expiresAt: string;
}
