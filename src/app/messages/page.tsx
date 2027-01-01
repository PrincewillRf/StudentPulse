import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import {
  fetchIsYarnEnabled,
  fetchMyYarnThreads,
  fetchYarnMessages,
  fetchYarnUnreadCounts,
  getYarnTimestampMs,
} from "@/modules/messages/messages-service";
import { YarnScreen } from "@/modules/messages/components/YarnScreen";

export const metadata: Metadata = { title: "Yarn" };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function YarnContent({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; name?: string }>;
}) {
  await io();
  const renderedAtMs = getYarnTimestampMs();
  const [isEnabled, supabase, resolvedParams] = await Promise.all([
    fetchIsYarnEnabled(),
    createSupabaseServerClient(),
    searchParams,
  ]);

  const userRes = supabase ? await supabase.auth.getUser() : null;
  const uid = userRes?.data.user?.id ?? null;

  const threads = isEnabled && uid ? await fetchMyYarnThreads() : [];
  const initialUnreadByThread: Record<string, number> =
    isEnabled && uid ? await fetchYarnUnreadCounts() : {};

  const rawTo = resolvedParams.to?.trim() ?? "";
  const rawName = resolvedParams.name?.trim().slice(0, 60) || "Student";
  const initialRecipient =
    rawTo &&
    UUID_RE.test(rawTo) &&
    rawTo !== uid &&
    rawName !== "Deleted student"
      ? { userId: rawTo, displayName: rawName, homeCampusId: "" }
      : null;

  const matchedThread = initialRecipient
    ? threads.find((t) => t.peerId === initialRecipient.userId) ?? null
    : null;
  const initialMessages =
    isEnabled && uid && matchedThread
      ? { [matchedThread.threadId]: await fetchYarnMessages(matchedThread.threadId) }
      : undefined;

  return (
    <YarnScreen
      isEnabled={isEnabled}
      currentUserId={uid}
      renderedAtMs={renderedAtMs}
      serverThreads={threads}
      initialRecipient={initialRecipient}
      initialMessagesByThread={initialMessages}
      initialUnreadByThread={initialUnreadByThread}
    />
  );
}

export default function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string; name?: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading Yarn..." />}>
        <YarnContent searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
