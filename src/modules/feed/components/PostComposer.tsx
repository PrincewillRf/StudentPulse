"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import { io } from "next/cache";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { PhotoPicker, type SelectedPhotoItem } from "@/modules/core/components/PhotoPicker";
import {
  removeImagesFromBucket,
  uploadImageToBucket,
} from "@/modules/core/media-client";
import { MAX_FEED_PHOTOS } from "@/modules/core/media-utils";
import {
  loadPreviewDepartments,
  loadPreviewFaculties,
  loadPreviewProfile,
} from "@/modules/profiles/public-preview";
import type { DepartmentRecord, FacultyRecord } from "@/modules/profiles/types";
import { attachPostPhotosAction, createPostAction } from "../feed-actions";
import { formatVisibilitySummary, getCampusDisplay } from "../feed-utils";
import { loadPreviewPosts, savePreviewPosts } from "../preview-store";
import { validateCreatePostInput } from "../validation";
import {
  MAX_POST_BODY_LENGTH,
  POST_TYPE_META,
  type FeedPost,
  type LostKind,
  type PostType,
} from "../types";
import { PostCard } from "./PostCard";

const LEVELS = [100, 200, 300, 400, 500] as const;

/**
 * Lean post composer (StudentPulseDes.md Part 2):
 * - Type selector (Notice, Event, Deal, Lost, Other)
 * - Body with 500-char counter
 * - Event fields / Lost fields
 * - Optional "Where" row (Event, Deal, Lost)
 * - Single "For:" audience row + sheet with All / My campus / pick campuses + Narrow down
 * - No source field
 * - Optional Preview toggle
 * - Success screen ("Posted") with View post and Done
 */
export function PostComposer({
  initialHomeCampusId,
  initialFaculties,
  initialDepartments,
}: {
  initialHomeCampusId: string | null;
  initialFaculties: FacultyRecord[];
  initialDepartments: DepartmentRecord[];
}) {
  use(io());
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const previewProfile = useMemo(
    () => (isPreview ? loadPreviewProfile() : null),
    [isPreview]
  );
  const homeCampusId =
    initialHomeCampusId ??
    (previewProfile && !previewProfile.isDeleted
      ? previewProfile.homeCampusId
      : null);

  const faculties = useMemo(
    () => (isPreview ? loadPreviewFaculties() : initialFaculties),
    [isPreview, initialFaculties]
  );
  const departments = useMemo(
    () => (isPreview ? loadPreviewDepartments() : initialDepartments),
    [isPreview, initialDepartments]
  );

  const [type, setType] = useState<PostType>("notice");
  const [body, setBody] = useState("");
  const [whereCampusId, setWhereCampusId] = useState<string>("");
  const [whereSpot, setWhereSpot] = useState("");

  // Event fields
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [eventEndDate, setEventEndDate] = useState("");
  const [eventVenue, setEventVenue] = useState("");

  // Lost fields
  const [lostKind, setLostKind] = useState<LostKind>("lost");
  const [lostDate, setLostDate] = useState("");
  const [lostContact, setLostContact] = useState("");

  // "For:" audience defaults to home campus, or All campuses if unset.
  const [isAllCampuses, setIsAllCampuses] = useState<boolean>(!homeCampusId);
  const [audienceCampuses, setAudienceCampuses] = useState<string[]>(
    homeCampusId ? [homeCampusId] : []
  );
  const [narrowFacultyId, setNarrowFacultyId] = useState<string>("");
  const [narrowDepartmentId, setNarrowDepartmentId] = useState<string>("");
  const [narrowLevels, setNarrowLevels] = useState<number[]>([]);
  const [audienceSheetOpen, setAudienceSheetOpen] = useState(false);

  const [selectedPhotos, setSelectedPhotos] = useState<SelectedPhotoItem[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [published, setPublished] = useState<{
    postId: string;
    summary: string;
    warning?: string | null;
  } | null>(null);

  const selectedFacultyName = faculties.find((f) => f.id === narrowFacultyId)?.name ?? null;
  const selectedDeptName = departments.find((d) => d.id === narrowDepartmentId)?.name ?? null;

  const audienceSummary = formatVisibilitySummary({
    isAllCampuses,
    audienceCampuses,
    narrowFacultyName: selectedFacultyName,
    narrowDepartmentName: selectedDeptName,
    narrowLevels,
  });

  const draftPost: FeedPost = {
    id: "draft-preview",
    authorId: user?.id ?? "preview-user",
    authorName: previewProfile?.displayName ?? "You",
    type,
    body: body.trim() || "Your post text will appear here...",
    whereCampusId: whereCampusId || null,
    whereSpot: whereSpot.trim() || null,
    eventDate: eventDate || null,
    eventTime: eventTime || null,
    eventEndDate: eventEndDate || null,
    eventVenue: eventVenue || null,
    lostKind: type === "lost" ? lostKind : null,
    lostDate: lostDate || null,
    lostContact: lostContact || null,
    isAllCampuses,
    audienceCampuses,
    narrowFacultyId: narrowFacultyId || null,
    narrowFacultyName: selectedFacultyName,
    narrowDepartmentId: narrowDepartmentId || null,
    narrowDepartmentName: selectedDeptName,
    narrowLevels,
    hasPhoto: selectedPhotos.length > 0,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (!user && !isPreview) {
    return (
      <div className="px-4 py-12 text-center">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Log in to post
        </h1>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          Sign in with your email to share notices, events, deals, or lost items.
        </p>
        <button
          type="button"
          onClick={() => openLoginPrompt("post")}
          className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-6 text-[15px] font-medium text-white"
        >
          Log in
        </button>
      </div>
    );
  }

  if (published) {
    return (
      <div className="space-y-4 px-4 py-10">
        <div className="rounded-[12px] bg-[var(--brand-accent-tint)] p-5">
          <h1 className="text-[18px] font-semibold text-[var(--brand-accent-text)]">
            Posted
          </h1>
          <p className="mt-2 text-[15px] text-[var(--text)]">
            Your post is now visible to: <strong>{published.summary}</strong>.
          </p>
          {published.warning ? (
            <p className="mt-2 rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[13px] text-[var(--status-urgent)]">
              {published.warning}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-3">
          <Link
            href={`/posts/${published.postId}`}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            View post
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
          >
            Done
          </Link>
        </div>
      </div>
    );
  }

  const toggleCampus = (campusId: string) => {
    setIsAllCampuses(false);
    setAudienceCampuses((prev) =>
      prev.includes(campusId)
        ? prev.filter((id) => id !== campusId)
        : [...prev, campusId]
    );
  };

  const toggleLevel = (level: number) => {
    setNarrowLevels((prev) =>
      prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const payload = {
      type,
      body,
      whereCampusId: whereCampusId || null,
      whereSpot: whereSpot || null,
      eventDate: eventDate || null,
      eventTime: eventTime || null,
      eventEndDate: eventEndDate || null,
      eventVenue: eventVenue || null,
      lostKind: type === "lost" ? lostKind : null,
      lostDate: lostDate || null,
      lostContact: lostContact || null,
      isAllCampuses,
      audienceCampuses,
      narrowFacultyId: narrowFacultyId || null,
      narrowDepartmentId: narrowDepartmentId || null,
      narrowLevels,
    };

    const check = validateCreatePostInput(payload);
    if (!check.ok) {
      setFieldErrors(check.fieldErrors);
      setFormError("Check the highlighted fields and try again.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (isPreview) {
        const newId = `post-prev-${Date.now()}`;
        const created: FeedPost = {
          ...draftPost,
          id: newId,
          body: check.data.body,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const existing = loadPreviewPosts();
        savePreviewPosts([created, ...existing]);
        setPublished({ postId: newId, summary: audienceSummary });
        return;
      }

      const result = await createPostAction(check.data);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors ?? {});
        setFormError(result.message);
        return;
      }

      let photoWarning: string | null = null;
      if (selectedPhotos.length > 0 && user) {
        const uploadedPaths: string[] = [];
        for (let i = 0; i < selectedPhotos.length; i += 1) {
          setUploadStatus(
            `Compressing & uploading photo ${i + 1} of ${selectedPhotos.length}...`
          );
          const up = await uploadImageToBucket({
            bucket: "feed-photos",
            userId: user.id,
            file: selectedPhotos[i].file,
          });
          if (!up.ok) {
            photoWarning = up.message;
            break;
          }
          uploadedPaths.push(up.path);
        }

        if (uploadedPaths.length > 0) {
          setUploadStatus("Attaching photos...");
          const attach = await attachPostPhotosAction({
            postId: result.postId,
            storagePaths: uploadedPaths,
          });
          if (!attach.ok) {
            await removeImagesFromBucket({
              bucket: "feed-photos",
              paths: uploadedPaths,
            });
            photoWarning = attach.message;
          }
        }
      }

      setUploadStatus(null);
      setPublished({
        postId: result.postId,
        summary: audienceSummary,
        warning: photoWarning,
      });
    } finally {
      setUploadStatus(null);
      setIsSubmitting(false);
    }
  };

  const showWhereRow = type === "event" || type === "deal" || type === "lost";

  return (
    <div className="px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">New post</h1>
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center text-[15px] text-[var(--text-soft)] hover:text-[var(--text)]"
        >
          Cancel
        </Link>
      </div>

      {isPreview ? (
        <p className="mt-2 rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[12px] text-[var(--text)]">
          Preview mode: posts are saved in this browser only until Supabase dev keys are added.
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-4 space-y-5" noValidate>
        {formError ? (
          <div role="alert" className="rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[15px] text-[var(--status-urgent)]">
            {formError}
          </div>
        ) : null}

        {/* Post type picker */}
        <div>
          <span className="block text-[15px] font-medium text-[var(--text)]">
            Type
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {POST_TYPE_META.map((item) => {
              const selected = type === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setType(item.id)}
                  className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[15px] ${
                    selected
                      ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                      : "border-[var(--line)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-info)]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-soft)]">
            {POST_TYPE_META.find((m) => m.id === type)?.hint}
          </p>
        </div>

        {/* Body text with 500-char counter */}
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="post-body" className="text-[15px] font-medium text-[var(--text)]">
              Details
            </label>
            <span
              className={`text-[12px] ${
                body.length > MAX_POST_BODY_LENGTH
                  ? "font-semibold text-[var(--status-urgent)]"
                  : "text-[var(--text-soft)]"
              }`}
            >
              {body.length}/{MAX_POST_BODY_LENGTH}
            </span>
          </div>
          <textarea
            id="post-body"
            rows={4}
            maxLength={MAX_POST_BODY_LENGTH}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share clear, useful details for fellow students..."
            className="mt-1 block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px] text-[var(--text)]"
          />
          {fieldErrors.body ? (
            <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
              {fieldErrors.body}
            </p>
          ) : null}
        </div>

        {/* Event-specific fields */}
        {type === "event" ? (
          <div className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="event-date" className="block text-[15px] font-medium text-[var(--text)]">
                  Event date (required)
                </label>
                <input
                  id="event-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
                {fieldErrors.eventDate ? (
                  <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                    {fieldErrors.eventDate}
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor="event-time" className="block text-[15px] font-medium text-[var(--text)]">
                  Time (optional)
                </label>
                <input
                  id="event-time"
                  type="text"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  placeholder="e.g. 2:00 PM"
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="event-venue" className="block text-[15px] font-medium text-[var(--text)]">
                  Venue (optional)
                </label>
                <input
                  id="event-venue"
                  type="text"
                  value={eventVenue}
                  onChange={(e) => setEventVenue(e.target.value)}
                  placeholder="e.g. Hall B"
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
              </div>
              <div>
                <label htmlFor="event-end-date" className="block text-[15px] font-medium text-[var(--text)]">
                  End date (optional)
                </label>
                <input
                  id="event-end-date"
                  type="date"
                  value={eventEndDate}
                  onChange={(e) => setEventEndDate(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
                {fieldErrors.eventEndDate ? (
                  <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                    {fieldErrors.eventEndDate}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Lost / Found fields */}
        {type === "lost" ? (
          <div className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <div className="flex gap-2">
              {(["lost", "found"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLostKind(k)}
                  className={`min-h-[44px] flex-1 cursor-pointer rounded-[8px] border text-[15px] ${
                    lostKind === k
                      ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                      : "border-[var(--line)] text-[var(--text)]"
                  }`}
                >
                  {k === "lost" ? "Lost item" : "Found item"}
                </button>
              ))}
            </div>
            <p className="text-[12px] text-[var(--text-soft)]">
              Tip: leave out one identifying detail and ask claimants to describe it.
            </p>
            <div>
              <label htmlFor="lost-date" className="block text-[15px] font-medium text-[var(--text)]">
                Date (optional)
              </label>
              <input
                id="lost-date"
                type="date"
                value={lostDate}
                onChange={(e) => setLostDate(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
              />
            </div>
            <div>
              <label htmlFor="lost-contact" className="block text-[15px] font-medium text-[var(--text)]">
                Contact (optional, logged-in students only)
              </label>
              <input
                id="lost-contact"
                type="text"
                maxLength={120}
                value={lostContact}
                onChange={(e) => setLostContact(e.target.value)}
                placeholder="Phone or pickup desk"
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
              />
            </div>
          </div>
        ) : null}

        {/* Optional "Where" row (Event, Deal, Lost) */}
        {showWhereRow ? (
          <div className="space-y-3 rounded-[12px] border border-[var(--line)] p-4">
            <span className="block text-[15px] font-medium text-[var(--text)]">
              Where it happens (optional)
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="where-campus" className="block text-[12px] text-[var(--text-soft)]">
                  Campus
                </label>
                <select
                  id="where-campus"
                  value={whereCampusId}
                  onChange={(e) => setWhereCampusId(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                >
                  <option value="">Not specified</option>
                  {CAMPUSES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="where-spot" className="block text-[12px] text-[var(--text-soft)]">
                  Spot
                </label>
                <input
                  id="where-spot"
                  type="text"
                  maxLength={120}
                  value={whereSpot}
                  onChange={(e) => setWhereSpot(e.target.value)}
                  placeholder="e.g. Near main gate"
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Single "For:" audience row */}
        <div>
          <button
            type="button"
            onClick={() => setAudienceSheetOpen(true)}
            className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-left"
          >
            <span className="text-[15px] text-[var(--text)]">
              <strong>For:</strong> {audienceSummary}
            </span>
            <span className="shrink-0 text-[12px] font-medium text-[var(--brand-primary)]">
              Change
            </span>
          </button>
          {fieldErrors.audience ? (
            <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
              {fieldErrors.audience}
            </p>
          ) : null}
        </div>

        {/* Optional mobile photo upload (compressed client-side; hidden from guests) */}
        <div className="rounded-[12px] border border-[var(--line)] p-4">
          <PhotoPicker
            label="Photos (optional)"
            hint="Up to 3 photos (JPEG, PNG, WebP). Compressed on your phone before upload. Hidden from logged-out guests."
            maxPhotos={MAX_FEED_PHOTOS}
            items={selectedPhotos}
            onChange={setSelectedPhotos}
            disabled={isSubmitting}
          />
        </div>

        {/* Optional Preview toggle */}
        <div>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="min-h-[44px] cursor-pointer text-[15px] font-medium text-[var(--brand-primary)] underline"
          >
            {showPreview ? "Hide preview" : "Preview card"}
          </button>
          {showPreview ? (
            <div className="mt-2">
              <PostCard post={draftPost} isLoggedIn isPreview />
            </div>
          ) : null}
        </div>

        {uploadStatus ? (
          <p role="status" className="text-[13px] font-medium text-[var(--text-soft)]">
            {uploadStatus}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
        >
          {isSubmitting ? uploadStatus || "Posting..." : "Post"}
        </button>
      </form>

      {/* "For:" audience sheet */}
      {audienceSheetOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audience-sheet-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          onClick={() => setAudienceSheetOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="audience-sheet-title" className="text-[18px] font-semibold text-[var(--text)]">
              Who is this post for?
            </h2>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setIsAllCampuses(true);
                  setAudienceCampuses([]);
                }}
                className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-[8px] border px-3 text-[15px] ${
                  isAllCampuses
                    ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                    : "border-[var(--line)] text-[var(--text)]"
                }`}
              >
                <span>All campuses</span>
                {isAllCampuses ? <span>Selected</span> : null}
              </button>

              {homeCampusId ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsAllCampuses(false);
                    setAudienceCampuses([homeCampusId]);
                  }}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-[8px] border px-3 text-[15px] ${
                    !isAllCampuses &&
                    audienceCampuses.length === 1 &&
                    audienceCampuses[0] === homeCampusId
                      ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                      : "border-[var(--line)] text-[var(--text)]"
                  }`}
                >
                  <span>My campus ({getCampusDisplay(homeCampusId).label})</span>
                </button>
              ) : null}

              <p className="pt-2 text-[12px] font-medium text-[var(--text-soft)]">
                Or pick campuses
              </p>
              <div className="grid grid-cols-2 gap-2">
                {CAMPUSES.map((c) => {
                  const picked = !isAllCampuses && audienceCampuses.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleCampus(c.id)}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[8px] border px-3 text-[15px] ${
                        picked
                          ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                          : "border-[var(--line)] text-[var(--text)]"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: c.dotColorVar }}
                        aria-hidden="true"
                      />
                      <span>{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 space-y-3 border-t border-[var(--line)] pt-4">
              <p className="text-[15px] font-medium text-[var(--text)]">
                Narrow it down (optional)
              </p>
              <div>
                <label htmlFor="aud-faculty" className="block text-[12px] text-[var(--text-soft)]">
                  Faculty
                </label>
                <select
                  id="aud-faculty"
                  value={narrowFacultyId}
                  onChange={(e) => setNarrowFacultyId(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                >
                  <option value="">Any faculty</option>
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="aud-dept" className="block text-[12px] text-[var(--text-soft)]">
                  Department
                </label>
                <select
                  id="aud-dept"
                  value={narrowDepartmentId}
                  onChange={(e) => setNarrowDepartmentId(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                >
                  <option value="">Any department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="block text-[12px] text-[var(--text-soft)]">
                  Levels
                </span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {LEVELS.map((lvl) => {
                    const active = narrowLevels.includes(lvl);
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => toggleLevel(lvl)}
                        className={`min-h-[44px] cursor-pointer rounded-[8px] border px-3 text-[12px] ${
                          active
                            ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-semibold text-[var(--brand-accent-text)]"
                            : "border-[var(--line)] text-[var(--text)]"
                        }`}
                      >
                        {lvl}L
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAudienceSheetOpen(false)}
              className="mt-6 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
