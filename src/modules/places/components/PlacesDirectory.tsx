"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CAMPUSES } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import {
  filterPlaces,
  getPlaceConfirmationLabel,
} from "../places-utils";
import { SEED_PREVIEW_PLACES } from "../preview-store";
import {
  MIN_REVIEWS_FOR_AVERAGE,
  PLACE_CATEGORIES,
  type PlaceCategory,
  type PlaceLocationType,
  type PlaceRecord,
} from "../types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

/**
 * Step 9 Places directory:
 * - Campus chips, one Inside campus / Around campus toggle, category chips.
 * - Card shows name; category, location type & campus; price & confirmation/STUDENT-ADDED/may be outdated.
 * - Responsive 1-column on mobile, 2-column on tablet/desktop.
 */
export function PlacesDirectory({
  serverPlaces,
  renderedAtMs,
}: {
  serverPlaces: PlaceRecord[];
  renderedAtMs: number;
}) {
  const { isSupabaseReady, user, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [campusId, setCampusId] = useState<string>("all");
  const [locationType, setLocationType] = useState<PlaceLocationType | "all">("all");
  const [category, setCategory] = useState<PlaceCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const sourcePlaces = isPreview ? SEED_PREVIEW_PLACES : serverPlaces;

  const filtered = useMemo(
    () =>
      filterPlaces(sourcePlaces, {
        campusId,
        locationType,
        category,
        query: searchQuery,
      }),
    [sourcePlaces, campusId, locationType, category, searchQuery]
  );

  return (
    <div className="pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <div>
          <h1 className="text-[18px] font-semibold text-[var(--text)]">Places</h1>
          <p className="text-[12px] text-[var(--text-soft)]">
            Hostels, food, print, laundry, health, and hangouts around EBSU.
          </p>
        </div>

        {isPreview || user ? (
          <Link
            href="/places/new"
            className="inline-flex min-h-[44px] items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            + Add place
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => openLoginPrompt("add a place")}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            + Add place
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="space-y-3 border-b border-[var(--line)] px-4 py-3 md:px-6">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search hostel, food spot, print shop..."
          aria-label="Search places"
          className="block min-h-[44px] w-full rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[16px] text-[var(--text)]"
        />

        {/* Campus chips — single horizontal row on 360px phones so listings stay visible */}
        <div
          className="flex gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap"
          role="group"
          aria-label="Filter by campus"
        >
          <button
            type="button"
            onClick={() => setCampusId("all")}
            className={`min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border px-3 text-[13px] font-medium ${
              campusId === "all"
                ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                : "border-[var(--line-strong)]/60 bg-[var(--bg)] text-[var(--text-soft)] hover:text-[var(--text)]"
            }`}
          >
            All campuses
          </button>
          {CAMPUSES.map((c) => {
            const active = campusId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCampusId(c.id)}
                className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 text-[13px] font-medium ${
                  active
                    ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                    : "border-[var(--line-strong)]/60 bg-[var(--bg)] text-[var(--text-soft)] hover:text-[var(--text)]"
                }`}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: c.dotColorVar }}
                  aria-hidden="true"
                />
                {c.label}
              </button>
            );
          })}
        </div>

        {/* One Inside campus / Around campus toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex rounded-[8px] border border-[var(--line)] p-0.5"
            role="group"
            aria-label="Inside or around campus"
          >
            {(
              [
                { id: "all", label: "All" },
                { id: "inside", label: "Inside campus" },
                { id: "around", label: "Around campus" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLocationType(opt.id)}
                className={`min-h-[44px] cursor-pointer rounded-[6px] px-3 text-[13px] ${
                  locationType === opt.id
                    ? "bg-[var(--brand-primary)] font-medium text-white"
                    : "text-[var(--text-soft)] hover:text-[var(--text)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter by category">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border px-3 text-[13px] ${
              category === "all"
                ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                : "border-[var(--line)] text-[var(--text-soft)]"
            }`}
          >
            All
          </button>
          {PLACE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border px-3 text-[13px] ${
                category === cat
                  ? "border-[var(--brand-primary)] bg-[var(--surface-info)] font-medium text-[var(--brand-primary)]"
                  : "border-[var(--line)] text-[var(--text-soft)]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Directory list */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No matching spots listed"
          description="Clear a filter above or add a hostel, food spot, print shop, or pharmacy students use around this campus."
          action={
            campusId !== "all" || locationType !== "all" || category !== "all" || searchQuery.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setCampusId("all");
                  setLocationType("all");
                  setCategory("all");
                  setSearchQuery("");
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid grid-cols-1 divide-y divide-[var(--line)] border-b border-[var(--line)] md:grid-cols-2 md:gap-3 md:divide-y-0 md:border-b-0 md:p-6">
          {filtered.map((place) => {
            const campus = CAMPUS_MAP.get(place.campusId);
            const conf = getPlaceConfirmationLabel(place, renderedAtMs);
            const ratingText =
              place.reviewCount >= MIN_REVIEWS_FOR_AVERAGE && place.averageRating !== null
                ? `${place.averageRating.toFixed(1)} ★ (${place.reviewCount})`
                : place.reviewCount > 0
                  ? "few reviews"
                  : null;

            return (
              <li key={place.id}>
                <Link
                  href={`/places/${place.id}`}
                  className="flex h-full flex-col justify-between gap-2 px-4 py-3.5 transition-colors hover:bg-[var(--surface-info)]/50 md:rounded-[10px] md:border md:border-[var(--line-strong)]/60 md:bg-[var(--bg)] md:p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-[15px] font-semibold text-[var(--text)]">
                        {place.name}
                      </h2>
                      {ratingText ? (
                        <span className="shrink-0 text-[12px] font-medium text-[var(--text-soft)] tabular-nums">
                          {ratingText}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-soft)]">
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

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--text)]">
                      {place.priceNote ?? place.spot}
                    </span>
                    <span
                      className={
                        conf.isOutdated
                          ? "font-medium text-[var(--status-pending)]"
                          : place.isVerified
                            ? "font-medium text-[var(--status-verified)]"
                            : "text-[var(--text-soft)]"
                      }
                    >
                      {place.isVerified ? "Verified · " : ""}
                      {conf.label}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
