"use client";

import { useSyncExternalStore } from "react";
import { CampusFeedPlaceholder } from "@/modules/core/components/CampusFeedPlaceholder";
import { isSupabaseConfigured } from "@/modules/core/config";
import { loadPreviewProfile } from "../preview-store";

function subscribeStorage(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function getPreviewCampusSnapshot(): string | null {
  if (isSupabaseConfigured()) return null;
  const saved = loadPreviewProfile();
  return !saved.isDeleted && saved.homeCampusId ? saved.homeCampusId : null;
}

function getServerSnapshot(): string | null {
  return null;
}

/**
 * Keeps core's CampusFeedPlaceholder decoupled from the profiles module.
 * Passes the student's home campus so the "My campus" tab appears next to "All".
 */
export function FeedWithHomeCampus({
  serverHomeCampusId,
}: {
  serverHomeCampusId: string | null;
}) {
  const previewCampusId = useSyncExternalStore(
    subscribeStorage,
    getPreviewCampusSnapshot,
    getServerSnapshot
  );

  const effectiveCampusId = serverHomeCampusId ?? previewCampusId;
  return <CampusFeedPlaceholder homeCampusId={effectiveCampusId} />;
}
