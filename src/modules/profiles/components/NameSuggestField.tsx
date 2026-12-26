"use client";

import { useMemo, useState } from "react";
import { findExactDuplicate, suggestMatchingNames } from "../name-matching";
import type { NameReviewStatus } from "../types";

export interface NamedOption {
  id: string;
  campusId: string;
  name: string;
  normalizedName: string;
  reviewStatus: NameReviewStatus;
}

/**
 * Crowdsourced faculty/department input with live duplicate-prevention
 * suggestions (e.g. typing "comp sci" suggests "Computer Science").
 * Profiles link to the selected record ID — never copied text.
 */
export function NameSuggestField<T extends NamedOption>({
  id,
  label,
  placeholder,
  disabled,
  disabledReason,
  records,
  selectedId,
  onSelect,
  onCreateNew,
}: {
  id: string;
  label: string;
  placeholder: string;
  disabled?: boolean;
  disabledReason?: string;
  records: readonly T[];
  selectedId: string | null;
  onSelect: (record: T | null) => void;
  onCreateNew: (rawName: string) => Promise<{ ok: true; record: T } | { ok: false; message: string }>;
}) {
  const selectedRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? null,
    [records, selectedId]
  );

  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestions = useMemo(
    () => suggestMatchingNames(query, records, 6),
    [query, records]
  );
  const exactMatch = useMemo(
    () => findExactDuplicate(query, records),
    [query, records]
  );

  const handleCreate = async () => {
    setError(null);
    if (exactMatch) {
      onSelect(exactMatch);
      setQuery("");
      setIsOpen(false);
      return;
    }

    setIsCreating(true);
    try {
      const result = await onCreateNew(query);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onSelect(result.record);
      setQuery("");
      setIsOpen(false);
    } finally {
      setIsCreating(false);
    }
  };

  if (selectedRecord && !isOpen) {
    return (
      <div>
        <span className="block text-[15px] font-medium text-[var(--text)]">
          {label}
        </span>
        <div className="mt-1 flex min-h-[44px] items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2">
          <div className="min-w-0">
            <span className="block truncate text-[15px] text-[var(--text)]">
              {selectedRecord.name}
            </span>
            {selectedRecord.reviewStatus === "unreviewed" ? (
              <span className="block text-[12px] text-[var(--status-pending)]">
                Unreviewed entry — admins can rename or merge duplicates
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setQuery(selectedRecord.name);
                setError(null);
                setIsOpen(true);
              }}
              className="min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[12px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)] disabled:opacity-50"
            >
              Change
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                onSelect(null);
                setQuery("");
                setError(null);
              }}
              className="min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[12px] text-[var(--text-soft)] hover:bg-[var(--surface-info)] hover:text-[var(--text)] disabled:opacity-50"
            >
              Clear
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label
        htmlFor={id}
        className="block text-[15px] font-medium text-[var(--text)]"
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={query}
        disabled={disabled}
        autoComplete="off"
        placeholder={disabled && disabledReason ? disabledReason : placeholder}
        onFocus={() => setIsOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setError(null);
          setIsOpen(true);
        }}
        className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)] disabled:bg-[var(--surface-info)] disabled:text-[var(--text-soft)]"
      />
      {disabled && disabledReason ? (
        <p className="mt-1 text-[12px] text-[var(--text-soft)]">
          {disabledReason}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
          {error}
        </p>
      ) : null}

      {!disabled && isOpen && query.trim().length >= 2 ? (
        <div className="mt-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg)]">
          {suggestions.length > 0 ? (
            <div>
              <p className="border-b border-[var(--line)] px-3 py-2 text-[12px] text-[var(--text-soft)]">
                Existing entries on this campus — tap to avoid duplicates
              </p>
              <ul className="divide-y divide-[var(--line)]">
                {suggestions.map((item) => (
                  <li key={item.record.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(item.record);
                        setQuery("");
                        setIsOpen(false);
                        setError(null);
                      }}
                      className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[15px] text-[var(--text)] hover:bg-[var(--brand-accent-tint)]"
                    >
                      <span>{item.record.name}</span>
                      <span className="shrink-0 text-[12px] text-[var(--text-soft)]">
                        {item.record.reviewStatus === "unreviewed"
                          ? "Unreviewed"
                          : item.reason === "alias"
                            ? "Match"
                            : "Use"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="border-b border-[var(--line)] px-3 py-2 text-[12px] text-[var(--text-soft)]">
              No close matches found on this campus yet.
            </p>
          )}

          {!exactMatch ? (
            <button
              type="button"
              disabled={isCreating}
              onClick={handleCreate}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-b-[8px] bg-[var(--surface-info)] px-3 py-2 text-left text-[15px] font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-accent-tint)] disabled:opacity-60"
            >
              <span>
                {isCreating
                  ? "Adding..."
                  : `Add "${query.trim()}" as new ${label.toLowerCase()}`}
              </span>
              <span className="shrink-0 text-[12px] font-normal text-[var(--text-soft)]">
                Unreviewed
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
