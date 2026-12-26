"use client";

import { useState } from "react";
import { CAMPUSES } from "@/modules/core/config";

/**
 * One-time skippable prompt shown after first login when home campus is unset.
 * Setting a home campus adds the "My campus" tab next to "All" in the feed.
 */
export function HomeCampusPrompt({
  onSelectCampus,
  onSkip,
}: {
  onSelectCampus: (campusId: string) => Promise<void> | void;
  onSkip: () => Promise<void> | void;
}) {
  const [selected, setSelected] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!selected) return;
    setIsSaving(true);
    try {
      await onSelectCampus(selected);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="home-campus-prompt-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]">
        <h2
          id="home-campus-prompt-title"
          className="text-[18px] font-semibold text-[var(--text)]"
        >
          Pick your home campus
        </h2>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          This adds a My campus tab next to All in the feed. You can change or
          skip this anytime.
        </p>

        <fieldset className="mt-4 space-y-2">
          <legend className="sr-only">Home campus</legend>
          {CAMPUSES.map((campus) => {
            const isSelected = selected === campus.id;
            return (
              <label
                key={campus.id}
                className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[8px] border px-3 py-2 text-[15px] ${
                  isSelected
                    ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                    : "border-[var(--line)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-info)]"
                }`}
              >
                <input
                  type="radio"
                  name="home-campus-choice"
                  value={campus.id}
                  checked={isSelected}
                  onChange={() => setSelected(campus.id)}
                  className="h-4 w-4 accent-[var(--brand-primary)]"
                />
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: campus.dotColorVar }}
                  aria-hidden="true"
                />
                <span>{campus.label}</span>
              </label>
            );
          })}
        </fieldset>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            disabled={!selected || isSaving}
            onClick={handleSave}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Saving..." : "Save home campus"}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onSkip}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] px-4 text-[15px] text-[var(--text-soft)] hover:text-[var(--text)]"
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
