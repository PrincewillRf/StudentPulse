import type {
  ReportedYarnThreadRow,
  YarnMessageRecord,
  YarnRecipientOption,
  YarnThreadSummary,
} from "./types";

/**
 * Sample data used ONLY when Supabase env vars are not connected (offline preview).
 */

export const PREVIEW_YARN_USER_ID = "preview-me";

export const SEED_PREVIEW_YARN_RECIPIENTS: YarnRecipientOption[] = [
  { userId: "preview-peer-1", displayName: "Adaeze", homeCampusId: "ishieke" },
  { userId: "preview-peer-2", displayName: "Chinedu", homeCampusId: "permsite" },
  { userId: "preview-peer-3", displayName: "Ngozi", homeCampusId: "presco" },
];

export const SEED_PREVIEW_YARN_THREADS: YarnThreadSummary[] = [
  {
    threadId: "preview-thread-1",
    peerId: "preview-peer-1",
    peerDisplayName: "Adaeze",
    lastMessageBody: "Shuttle from Perm Site gate is ₦300 right now.",
    lastMessageAt: "2026-12-30T13:20:00.000Z",
    lastMessageExpiresAt: "2026-12-31T13:20:00.000Z",
    isBlockedByMe: false,
    hasBlockedMe: false,
    hasOpenReportByMe: false,
  },
];

export const SEED_PREVIEW_YARN_MESSAGES: Record<string, YarnMessageRecord[]> = {
  "preview-thread-1": [
    {
      messageId: "preview-msg-1",
      senderId: "preview-me",
      body: "Did GST 201 venue change for Ishieke today?",
      createdAt: "2026-12-30T13:15:00.000Z",
      expiresAt: "2026-12-31T13:15:00.000Z",
    },
    {
      messageId: "preview-msg-2",
      senderId: "preview-peer-1",
      body: "Shuttle from Perm Site gate is ₦300 right now.",
      createdAt: "2026-12-30T13:20:00.000Z",
      expiresAt: "2026-12-31T13:20:00.000Z",
    },
  ],
};

export const SEED_PREVIEW_REPORTED_YARN: ReportedYarnThreadRow[] = [
  {
    reportId: "preview-yr-1",
    threadId: "preview-thread-reported-1",
    reporterName: "Chinedu",
    reason: "Abusive",
    note: "Repeated insults after lecture notice reply.",
    messageCount: 2,
    createdAt: "2026-12-30T12:00:00.000Z",
  },
];
