"use client";

import Link from "next/link";
import { useState } from "react";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { ShareButton } from "@/modules/core/components/ShareButton";
import { ReportDialog } from "@/modules/reports/components/ReportDialog";
import {
  setPlaceVerifiedAction,
  submitPlaceCheckAction,
  submitPlaceReviewAction,
} from "../places-actions";
import {
  getPlaceConfirmationLabel,
  isSafeTelNumber,
  isValidHttpsUrl,
  isValidHttpUrl,
  summarizeRatings,
} from "../places-utils";
import type { PlaceCheckKind, PlaceRecord, PlaceReview } from "../types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

/**
 * Step 9 Place detail screen:
 * - Photos stay visible to guests (confirmed by owner).
 * - Spot, price, hours, map & call buttons.
 * - "Still accurate?" and "Changed" confirmations.
 * - 1-5 star editable review form (blocked for the person who added the place).
 * - Average rating shown only with 3+ reviews, otherwise "few reviews".
 */
export function PlaceDetailScreen({
  place,
  initialReviews,
  renderedAtMs,
  followSlot,
  canVerifyPlace = false,
}: {
  place: PlaceRecord;
  initialReviews: PlaceReview[];
  renderedAtMs: number;
  followSlot?: React.ReactNode;
  canVerifyPlace?: boolean;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [reviews, setReviews] = useState<PlaceReview[]>(initialReviews);
  const [isVerified, setIsVerified] = useState<boolean>(place.isVerified);
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: "place" | "review";
    id: string;
    label: string;
  } | null>(null);

  const campus = CAMPUS_MAP.get(place.campusId);
  const conf = getPlaceConfirmationLabel(place, renderedAtMs);
  const ratingSummary = summarizeRatings(reviews.map((r) => r.rating));
  const isOwner = Boolean(user && place.addedBy && user.id === place.addedBy);

  const handleCheck = async (kind: PlaceCheckKind) => {
    setFeedback(null);
    if (!isPreview && !user) {
      openLoginPrompt("confirm place details");
      return;
    }
    if (isPreview) {
      setFeedback({
        kind: "ok",
        text: kind === "accurate" ? "Marked still accurate (preview)." : "Flagged as changed (preview).",
      });
      return;
    }

    setBusy(`check-${kind}`);
    const res = await submitPlaceCheckAction({ placeId: place.id, kind });
    setBusy(null);
    if (!res.ok) return setFeedback({ kind: "error", text: res.message });

    setFeedback({
      kind: "ok",
      text:
        kind === "accurate"
          ? "Thanks — confirmed as accurate today."
          : "Thanks — flagged that details may have changed.",
    });
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!isPreview && !user) {
      openLoginPrompt("write a review");
      return;
    }
    if (isPreview) {
      const next: PlaceReview = {
        id: `preview-${reviews.length + 1}`,
        placeId: place.id,
        authorId: "preview-me",
        authorName: "You",
        rating,
        comment: comment.trim(),
        createdAt: new Date(renderedAtMs).toISOString(),
        updatedAt: new Date(renderedAtMs).toISOString(),
      };
      setReviews((prev) => [next, ...prev]);
      setComment("");
      setFeedback({ kind: "ok", text: "Review saved (preview)." });
      return;
    }

    setBusy("review");
    const res = await submitPlaceReviewAction({
      placeId: place.id,
      rating,
      comment,
    });
    setBusy(null);
    if (!res.ok) return setFeedback({ kind: "error", text: res.message });

    setComment("");
    setFeedback({ kind: "ok", text: "Your review has been saved." });
  };

  const handleToggleVerify = async () => {
    setFeedback(null);
    const nextVerified = !isVerified;
    setBusy("verify");
    const res = await setPlaceVerifiedAction({ placeId: place.id, verified: nextVerified });
    setBusy(null);
    if (!res.ok) return setFeedback({ kind: "error", text: res.message });
    setIsVerified(nextVerified);
    setFeedback({
      kind: "ok",
      text: nextVerified ? "Place verified and logged." : "Verification removed and logged.",
    });
  };

  const [failedPhotoIds, setFailedPhotoIds] = useState<string[]>([]);
  const safePhotos = place.photos.filter((photo) => isValidHttpsUrl(photo.photoUrl));
  const safeMapUrl = place.mapUrl && isValidHttpUrl(place.mapUrl) ? place.mapUrl : null;
  const safePhone = place.phoneNumber && isSafeTelNumber(place.phoneNumber) ? place.phoneNumber : null;

  return (
    <div className="pb-10">
      <div className="border-b border-[var(--line)] px-4 py-3 md:px-6">
        <Link
          href="/places"
          className="inline-flex min-h-[44px] items-center text-[13px] text-[var(--brand-primary)] underline"
        >
          ← All places
        </Link>

        <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-[20px] font-semibold text-[var(--text)]">{place.name}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--text-soft)]">
              <span>{place.category}</span>
              <span>·</span>
              <span>{place.locationType === "inside" ? "Inside campus" : "Around campus"}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                {campus ? (
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: campus.dotColorVar }}
                    aria-hidden="true"
                  />
                ) : null}
                {campus?.label ?? place.campusId}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {followSlot}
            <span
              className={`text-[12px] font-medium ${
                conf.isOutdated
                  ? "text-[var(--status-pending)]"
                  : isVerified
                    ? "text-[var(--status-verified)]"
                    : "text-[var(--text-soft)]"
              }`}
            >
              {isVerified ? "Verified · " : ""}
              {conf.label}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-6 px-4 py-4 md:px-6">
        {/* Photos — visible to guests as confirmed by owner */}
        {safePhotos.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {safePhotos.map((photo) =>
              failedPhotoIds.includes(photo.id) ? (
                <div
                  key={photo.id}
                  className="flex aspect-[4/3] w-full items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--surface-info)]/40 px-3 text-center text-[12px] text-[var(--text-soft)]"
                >
                  {photo.caption || "Photo unavailable"}
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={photo.id}
                  src={photo.photoUrl}
                  alt={photo.caption || `${place.name} photo`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedPhotoIds((prev) =>
                      prev.includes(photo.id) ? prev : [...prev, photo.id]
                    )
                  }
                  className="aspect-[4/3] w-full rounded-[8px] border border-[var(--line)] object-cover"
                />
              )
            )}
          </div>
        ) : null}

        {/* Details */}
        <div className="space-y-2 rounded-[10px] border border-[var(--line)] p-4 text-[14px]">
          <p><strong>Spot:</strong> {place.spot}</p>
          {place.priceNote ? <p><strong>Price:</strong> {place.priceNote}</p> : null}
          {place.hoursNote ? <p><strong>Hours:</strong> {place.hoursNote}</p> : null}

          <div className="flex flex-wrap gap-2 pt-2">
            {safeMapUrl ? (
              <a
                href={safeMapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
              >
                Open map
              </a>
            ) : null}
            {safePhone ? (
              <a
                href={`tel:${safePhone.replace(/\s+/g, "")}`}
                className="inline-flex min-h-[44px] items-center rounded-[8px] border border-[var(--line)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
              >
                Call {safePhone}
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => handleCheck("accurate")}
              disabled={busy === "check-accurate"}
              className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] border border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] px-4 text-[14px] font-medium text-[var(--brand-accent-text)]"
            >
              Still accurate?
            </button>
            <button
              type="button"
              onClick={() => handleCheck("changed")}
              disabled={busy === "check-changed"}
              className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] border border-[var(--line)] px-4 text-[14px] text-[var(--text-soft)] hover:bg-[var(--surface-info)]"
            >
              Changed
            </button>
            {!isPreview ? (
              <ShareButton
                path={`/places/${place.id}`}
                title={place.name}
                text={`${place.name} — ${place.category} (${campus?.label ?? place.campusId}). ${place.spot}`}
              />
            ) : null}
            {canVerifyPlace ? (
              <button
                type="button"
                onClick={handleToggleVerify}
                disabled={busy === "verify"}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] border border-[var(--brand-primary)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)] disabled:opacity-50"
              >
                {isVerified ? "Unverify" : "Verify place"}
              </button>
            ) : null}
            {!isOwner ? (
              <button
                type="button"
                onClick={() => {
                  if (!isPreview && !user) return openLoginPrompt("report this place");
                  setReportTarget({ type: "place", id: place.id, label: place.name });
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] px-3 text-[13px] text-[var(--text-soft)] hover:text-[var(--text)]"
              >
                Report
              </button>
            ) : null}
          </div>
        </div>

        {feedback ? (
          <p
            role="status"
            className={`rounded-[8px] px-3 py-2 text-[13px] ${
              feedback.kind === "ok"
                ? "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                : "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
            }`}
          >
            {feedback.text}
          </p>
        ) : null}

        {/* Reviews section */}
        <section aria-labelledby="reviews-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="reviews-heading" className="text-[16px] font-semibold text-[var(--text)]">
              Reviews
            </h2>
            <span className="text-[13px] font-medium text-[var(--text-soft)] tabular-nums">
              {ratingSummary.label}
            </span>
          </div>

          {isOwner ? (
            <p className="rounded-[8px] bg-[var(--surface-info)] p-3 text-[13px] text-[var(--text-soft)]">
              You added this place, so you cannot review it.
            </p>
          ) : (
            <form onSubmit={handleReviewSubmit} className="space-y-3 rounded-[10px] border border-[var(--line)] p-4">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`${star} star${star === 1 ? "" : "s"}`}
                    className={`min-h-[44px] min-w-[44px] cursor-pointer rounded-[8px] border text-[16px] ${
                      star <= rating
                        ? "border-[var(--status-pending)] bg-[var(--surface-info)] text-[var(--status-pending)]"
                        : "border-[var(--line)] text-[var(--text-soft)]"
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={3}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share an honest tip (one editable review per student)..."
                className="block w-full rounded-[8px] border border-[var(--line)] px-3 py-2 text-[14px]"
              />
              <button
                type="submit"
                disabled={busy === "review"}
                className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
              >
                Save review
              </button>
            </form>
          )}

          {reviews.length === 0 ? (
            <p className="text-[13px] text-[var(--text-soft)]">
              No reviews yet. Be the first to share your experience.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line)] rounded-[10px] border border-[var(--line)]">
              {reviews.map((rv) => (
                <li key={rv.id} className="space-y-1 p-4">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-medium text-[var(--text)]">
                      {rv.authorName} · <span className="text-[var(--status-pending)]">{rv.rating} ★</span>
                    </span>
                    {!(user && rv.authorId === user.id) ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isPreview && !user) return openLoginPrompt("report this review");
                          setReportTarget({ type: "review", id: rv.id, label: `Review by ${rv.authorName}` });
                        }}
                        className="min-h-[44px] cursor-pointer px-2 text-[12px] text-[var(--text-soft)] hover:text-[var(--text)]"
                      >
                        Report
                      </button>
                    ) : null}
                  </div>
                  <p className="text-[14px] text-[var(--text)]">{rv.comment}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {reportTarget ? (
        <ReportDialog
          key={`${reportTarget.type}-${reportTarget.id}`}
          isOpen={true}
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          campusId={place.campusId}
          onClose={() => setReportTarget(null)}
        />
      ) : null}
    </div>
  );
}
