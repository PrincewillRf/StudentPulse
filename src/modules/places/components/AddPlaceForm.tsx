"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { PhotoPicker, type SelectedPhotoItem } from "@/modules/core/components/PhotoPicker";
import {
  removeImagesFromBucket,
  uploadImageToBucket,
} from "@/modules/core/media-client";
import { MAX_PLACE_PHOTOS } from "@/modules/core/media-utils";
import { createPlaceAction } from "../places-actions";
import { findDuplicatePlaces, validateCreatePlaceInput } from "../places-utils";
import { SEED_PREVIEW_PLACES } from "../preview-store";
import { PLACE_CATEGORIES, type PlaceCategory, type PlaceLocationType, type PlaceRecord } from "../types";

/**
 * Step 9 Add place form:
 * - Required: name, category, campus, inside or around, spot.
 * - Optional & collapsed: price, hours, phone, map link, photo URLs (HTTPS).
 * - Live duplicate suggestions to avoid duplicate listings.
 */
export function AddPlaceForm({
  existingPlaces,
  defaultCampusId,
}: {
  existingPlaces: PlaceRecord[];
  defaultCampusId?: string | null;
}) {
  const router = useRouter();
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [name, setName] = useState("");
  const [category, setCategory] = useState<PlaceCategory>("Food");
  const [campusId, setCampusId] = useState(defaultCampusId || CAMPUSES[0].id);
  const [locationType, setLocationType] = useState<PlaceLocationType>("around");
  const [spot, setSpot] = useState("");

  const [priceNote, setPriceNote] = useState("");
  const [hoursNote, setHoursNote] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [selectedPhotos, setSelectedPhotos] = useState<SelectedPhotoItem[]>([]);
  const [photoUrlsText, setPhotoUrlsText] = useState("");
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const source = isPreview ? SEED_PREVIEW_PLACES : existingPlaces;
  const duplicates = useMemo(
    () => findDuplicatePlaces(name, campusId, source),
    [name, campusId, source]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isPreview && !user) {
      openLoginPrompt("add a place");
      return;
    }

    const photoUrls = photoUrlsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const check = validateCreatePlaceInput({
      name,
      category,
      campusId,
      locationType,
      spot,
      mapUrl,
      photoUrls,
    });
    if (!check.ok) {
      setError(check.message);
      return;
    }

    if (isPreview) {
      router.push("/places");
      return;
    }

    setSubmitting(true);
    const uploadedPaths: string[] = [];
    const uploadedUrls: string[] = [];

    try {
      if (selectedPhotos.length > 0 && user) {
        const remainingSlots = Math.max(0, MAX_PLACE_PHOTOS - photoUrls.length);
        const photosToUpload = selectedPhotos.slice(0, remainingSlots);
        for (let i = 0; i < photosToUpload.length; i += 1) {
          setUploadStatus(
            `Compressing & uploading photo ${i + 1} of ${photosToUpload.length}...`
          );
          const up = await uploadImageToBucket({
            bucket: "places-photos",
            userId: user.id,
            file: photosToUpload[i].file,
          });
          if (!up.ok) {
            await removeImagesFromBucket({
              bucket: "places-photos",
              paths: uploadedPaths,
            });
            setError(up.message);
            return;
          }
          uploadedPaths.push(up.path);
          if (up.publicUrl) {
            uploadedUrls.push(up.publicUrl);
          }
        }
      }

      setUploadStatus("Saving place...");
      const combinedPhotoUrls = [...uploadedUrls, ...photoUrls].slice(0, MAX_PLACE_PHOTOS);

      const res = await createPlaceAction({
        name,
        category,
        campusId,
        locationType,
        spot,
        priceNote,
        hoursNote,
        phoneNumber,
        mapUrl,
        photoUrls: combinedPhotoUrls,
      });

      if (!res.ok) {
        await removeImagesFromBucket({
          bucket: "places-photos",
          paths: uploadedPaths,
        });
        setError(res.message);
        return;
      }

      router.push(`/places/${res.placeId}`);
    } finally {
      setUploadStatus(null);
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 md:px-6 md:py-6">
      <Link
        href="/places"
        className="inline-flex min-h-[44px] items-center text-[13px] text-[var(--brand-primary)] underline"
      >
        ← Back to places
      </Link>

      <h1 className="mt-1 text-[20px] font-semibold text-[var(--text)]">Add a place</h1>
      <p className="mt-1 text-[13px] text-[var(--text-soft)]">
        New places show as STUDENT-ADDED until verified by an admin.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label htmlFor="place-name" className="block text-[13px] font-medium">
            Place name *
          </label>
          <input
            id="place-name"
            type="text"
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Chika Print Centre"
            className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
          />

          {duplicates.length > 0 ? (
            <div className="mt-2 rounded-[8px] bg-[var(--surface-info)] p-3 text-[12px]">
              <p className="font-medium text-[var(--text)]">
                Similar places already listed — check before adding a duplicate:
              </p>
              <ul className="mt-1 space-y-1">
                {duplicates.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/places/${d.id}`}
                      className="text-[var(--brand-primary)] underline"
                    >
                      {d.name} ({d.category} · {d.spot})
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="place-category" className="block text-[13px] font-medium">
              Category *
            </label>
            <select
              id="place-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
              className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
            >
              {PLACE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="place-campus" className="block text-[13px] font-medium">
              Campus *
            </label>
            <select
              id="place-campus"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
            >
              {CAMPUSES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Inside or around campus">
          {(
            [
              { id: "inside", label: "Inside campus" },
              { id: "around", label: "Around campus" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLocationType(opt.id)}
              className={`min-h-[44px] cursor-pointer rounded-[8px] border px-4 text-[14px] ${
                locationType === opt.id
                  ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                  : "border-[var(--line)] text-[var(--text-soft)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div>
          <label htmlFor="place-spot" className="block text-[13px] font-medium">
            Spot / landmark *
          </label>
          <input
            id="place-spot"
            type="text"
            required
            maxLength={160}
            value={spot}
            onChange={(e) => setSpot(e.target.value)}
            placeholder="e.g. Opposite the main gate beside the pharmacy"
            className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[15px]"
          />
        </div>

        <details className="rounded-[10px] border border-[var(--line)] p-4">
          <summary className="cursor-pointer text-[14px] font-medium text-[var(--text)]">
            Optional details (price, hours, contact, map, photos)
          </summary>
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                maxLength={100}
                value={priceNote}
                onChange={(e) => setPriceNote(e.target.value)}
                placeholder="Typical price (e.g. ₦50/page)"
                aria-label="Typical price"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <input
                type="text"
                maxLength={120}
                value={hoursNote}
                onChange={(e) => setHoursNote(e.target.value)}
                placeholder="Opening hours (e.g. Mon–Sat, 8am–6pm)"
                aria-label="Opening hours"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="tel"
                maxLength={30}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="Phone number (optional)"
                aria-label="Phone number"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
              <input
                type="url"
                value={mapUrl}
                onChange={(e) => setMapUrl(e.target.value)}
                placeholder="Map link (https://...)"
                aria-label="Map link"
                className="min-h-[44px] w-full rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
              />
            </div>
            <PhotoPicker
              label="Photos (optional)"
              hint="Up to 5 photos (JPEG, PNG, WebP). Compressed on your phone before upload. Places photos stay visible to guests."
              maxPhotos={MAX_PLACE_PHOTOS}
              items={selectedPhotos}
              onChange={setSelectedPhotos}
              disabled={submitting}
            />
            <details className="text-[12px] text-[var(--text-soft)]">
              <summary className="cursor-pointer py-1 font-medium">
                Or paste https:// photo links instead
              </summary>
              <textarea
                rows={2}
                value={photoUrlsText}
                onChange={(e) => setPhotoUrlsText(e.target.value)}
                placeholder="One https:// URL per line (max 5 total)"
                aria-label="Photo URLs"
                className="mt-2 w-full rounded-[8px] border border-[var(--line)] px-3 py-2 text-[14px] text-[var(--text)]"
              />
            </details>
          </div>
        </details>

        {uploadStatus ? (
          <p role="status" className="text-[13px] font-medium text-[var(--text-soft)]">
            {uploadStatus}
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-[8px] bg-[var(--surface-urgent)] px-3 py-2 text-[13px] font-medium text-[var(--status-urgent)]">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50 sm:w-auto sm:px-6"
        >
          {submitting ? uploadStatus || "Adding..." : "Add place"}
        </button>
      </form>
    </div>
  );
}
