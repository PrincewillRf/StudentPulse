"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CAMPUSES, APP_IDENTITY } from "@/modules/core/config";
import { useAuth } from "@/modules/core/auth-context";
import { signOutAction } from "@/modules/core/auth-actions";
import { LoadingState } from "@/modules/core/components/StateViews";
import {
  createDepartmentRecordAction,
  createFacultyRecordAction,
  deleteOwnAccountAction,
  saveProfileAction,
  setHomeCampusPromptAction,
} from "../profiles-actions";
import {
  DEFAULT_PREVIEW_PROFILE,
  loadPreviewDepartments,
  loadPreviewFaculties,
  loadPreviewProfile,
  resetPreviewProfile,
  savePreviewDepartments,
  savePreviewFaculties,
  savePreviewProfile,
} from "../preview-store";
import { normalizeName } from "../name-matching";
import { validateNewNameRecord, validateProfileInput } from "../validation";
import {
  STUDY_LEVELS,
  type DepartmentRecord,
  type FacultyRecord,
  type StudyLevel,
  type UserProfile,
} from "../types";
import { NameSuggestField } from "./NameSuggestField";
import { HomeCampusPrompt } from "./HomeCampusPrompt";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Phase 3 redesigned /me Profile & Account Management experience:
 * - Compact student identity summary card at the top (edit form collapsed by default).
 * - Dedicated Edit profile drawer/panel that collapses back to the summary after saving,
 *   preserves draft inputs on validation errors, and resets draft on cancel.
 * - Clear hierarchy: Identity -> My activity -> Consoles (if authorized) ->
 *   Account settings & privacy (private email, reset link, log out, Danger Zone) ->
 *   About & policies.
 * - Account deletion lives strictly inside Danger Zone under Account settings,
 *   requiring explicit "DELETE" text and password reauthentication (in live mode).
 */
export function ProfileScreen({
  initialProfile,
  initialFaculties,
  initialDepartments,
  adminEntrySlot,
  moderatorEntrySlot,
  followEntrySlot,
}: {
  initialProfile: UserProfile | null;
  initialFaculties: FacultyRecord[];
  initialDepartments: DepartmentRecord[];
  adminEntrySlot?: React.ReactNode;
  moderatorEntrySlot?: React.ReactNode;
  followEntrySlot?: React.ReactNode;
}) {
  const { user, isLoading, isSupabaseReady } = useAuth();
  const [previewMode, setPreviewMode] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(
    initialProfile ?? DEFAULT_PREVIEW_PROFILE
  );
  const [faculties, setFaculties] = useState<FacultyRecord[]>(initialFaculties);
  const [departments, setDepartments] = useState<DepartmentRecord[]>(initialDepartments);

  // Edit panel stays collapsed by default; draft syncs from saved profile when opened/cancelled.
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [homeCampusId, setHomeCampusId] = useState<string>(profile.homeCampusId ?? "");
  const [facultyId, setFacultyId] = useState<string | null>(profile.facultyId);
  const [departmentId, setDepartmentId] = useState<string | null>(profile.departmentId);
  const [level, setLevel] = useState<string>(profile.level ? String(profile.level) : "");
  const [matricNumber, setMatricNumber] = useState<string>(profile.matricNumber ?? "");

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Danger Zone deletion dialog state
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const syncDraftFromProfile = (source: UserProfile) => {
    setDisplayName(source.displayName);
    setHomeCampusId(source.homeCampusId ?? "");
    setFacultyId(source.facultyId);
    setDepartmentId(source.departmentId);
    setLevel(source.level ? String(source.level) : "");
    setMatricNumber(source.matricNumber ?? "");
    setFieldErrors({});
  };

  const openEditProfile = () => {
    syncDraftFromProfile(profile);
    setFeedback(null);
    setIsEditingProfile(true);
  };

  const cancelEditProfile = () => {
    syncDraftFromProfile(profile);
    setIsEditingProfile(false);
  };

  const closeDeleteDialog = () => {
    if (isDeleting) return;
    setConfirmDeleteOpen(false);
    setDeleteConfirmText("");
    setDeletePassword("");
    setDeleteError(null);
  };

  // Sync local preview store when preview mode is toggled on.
  const startPreview = () => {
    const loadedProfile = loadPreviewProfile();
    const safeProfile = loadedProfile.isDeleted ? DEFAULT_PREVIEW_PROFILE : loadedProfile;
    setProfile(safeProfile);
    syncDraftFromProfile(safeProfile);
    setFaculties(loadPreviewFaculties());
    setDepartments(loadPreviewDepartments());
    setFeedback(null);
    setIsEditingProfile(false);
    setSettingsOpen(false);
    setPreviewMode(true);
  };

  useEffect(() => {
    if (!confirmDeleteOpen && !isEditingProfile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (confirmDeleteOpen) {
        if (!isDeleting) {
          setConfirmDeleteOpen(false);
          setDeleteConfirmText("");
          setDeletePassword("");
          setDeleteError(null);
        }
      } else if (isEditingProfile && !isSaving) {
        setDisplayName(profile.displayName);
        setHomeCampusId(profile.homeCampusId ?? "");
        setFacultyId(profile.facultyId);
        setDepartmentId(profile.departmentId);
        setLevel(profile.level ? String(profile.level) : "");
        setMatricNumber(profile.matricNumber ?? "");
        setFieldErrors({});
        setIsEditingProfile(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDeleteOpen, isEditingProfile, isDeleting, isSaving, profile]);

  const campusFaculties = useMemo(
    () => (homeCampusId ? faculties.filter((f) => f.campusId === homeCampusId) : []),
    [faculties, homeCampusId]
  );
  const campusDepartments = useMemo(() => {
    if (!homeCampusId) return [];
    const onCampus = departments.filter((d) => d.campusId === homeCampusId);
    if (!facultyId) return onCampus;
    const sameFac = onCampus.filter((d) => d.facultyId === facultyId);
    const others = onCampus.filter((d) => d.facultyId !== facultyId);
    return [...sameFac, ...others];
  }, [departments, homeCampusId, facultyId]);

  const savedCampus = profile.homeCampusId ? CAMPUS_MAP.get(profile.homeCampusId) : null;
  const savedFacultyName = profile.facultyId
    ? faculties.find((f) => f.id === profile.facultyId)?.name ?? null
    : null;
  const savedDepartmentName = profile.departmentId
    ? departments.find((d) => d.id === profile.departmentId)?.name ?? null
    : null;
  const hasSavedEbsuBadge = Boolean(profile.matricNumber && profile.matricNumber.trim().length >= 4);

  const showHomeCampusPrompt =
    (Boolean(user) || previewMode) &&
    !profile.isDeleted &&
    !profile.homeCampusId &&
    !profile.homeCampusPromptDismissed;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setFieldErrors({});

    const check = validateProfileInput({
      displayName,
      homeCampusId: homeCampusId || null,
      level: level || null,
      matricNumber: matricNumber || null,
    });
    if (!check.ok) {
      setFieldErrors(check.fieldErrors);
      setFeedback({ kind: "error", text: "Check the highlighted fields and try again." });
      return;
    }

    setIsSaving(true);
    try {
      if (previewMode) {
        const next: UserProfile = {
          ...profile,
          displayName: check.displayName,
          homeCampusId: check.homeCampusId,
          facultyId,
          departmentId,
          level: check.level as StudyLevel | null,
          matricNumber: check.matricNumber,
          homeCampusPromptDismissed: true,
        };
        savePreviewProfile(next);
        setProfile(next);
        setIsEditingProfile(false);
        setFeedback({
          kind: "ok",
          text: "Profile saved in local preview.",
        });
        return;
      }

      const result = await saveProfileAction({
        displayName: check.displayName,
        homeCampusId: check.homeCampusId,
        facultyId,
        departmentId,
        level: check.level ? String(check.level) : null,
        matricNumber: check.matricNumber,
      });

      if (result.status === "error") {
        setFieldErrors(result.fieldErrors ?? {});
        setFeedback({ kind: "error", text: result.message ?? "Could not save profile." });
        return;
      }

      const updated: UserProfile = {
        ...profile,
        displayName: check.displayName,
        homeCampusId: check.homeCampusId,
        facultyId,
        departmentId,
        level: check.level,
        matricNumber: check.matricNumber,
        homeCampusPromptDismissed: true,
      };
      setProfile(updated);
      setIsEditingProfile(false);
      setFeedback({
        kind: "ok",
        text: "Profile updated. Your display name now reflects across StudentPulse.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateFaculty = async (rawName: string) => {
    if (!homeCampusId) {
      return { ok: false as const, message: "Select your home campus first." };
    }
    const check = validateNewNameRecord(rawName);
    if (!check.ok) return { ok: false as const, message: check.error };

    if (previewMode) {
      const record: FacultyRecord = {
        id: `fac-prev-${Date.now()}`,
        campusId: homeCampusId,
        name: check.name,
        normalizedName: normalizeName(check.name),
        reviewStatus: "unreviewed",
      };
      const updated = [...faculties, record];
      setFaculties(updated);
      savePreviewFaculties(updated);
      return { ok: true as const, record };
    }

    const result = await createFacultyRecordAction({
      campusId: homeCampusId,
      name: check.name,
    });
    if (result.ok) {
      setFaculties((prev) => [...prev, result.record]);
    }
    return result;
  };

  const handleCreateDepartment = async (rawName: string) => {
    if (!homeCampusId) {
      return { ok: false as const, message: "Select your home campus first." };
    }
    const check = validateNewNameRecord(rawName);
    if (!check.ok) return { ok: false as const, message: check.error };

    if (previewMode) {
      const record: DepartmentRecord = {
        id: `dept-prev-${Date.now()}`,
        campusId: homeCampusId,
        facultyId,
        name: check.name,
        normalizedName: normalizeName(check.name),
        reviewStatus: "unreviewed",
      };
      const updated = [...departments, record];
      setDepartments(updated);
      savePreviewDepartments(updated);
      return { ok: true as const, record };
    }

    const result = await createDepartmentRecordAction({
      campusId: homeCampusId,
      facultyId,
      name: check.name,
    });
    if (result.ok) {
      setDepartments((prev) => [...prev, result.record]);
    }
    return result;
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);

    if (deleteConfirmText.trim() !== "DELETE") {
      setDeleteError("Type DELETE exactly to confirm.");
      return;
    }
    if (!previewMode && !deletePassword) {
      setDeleteError("Enter your current password to verify it is you.");
      return;
    }

    setIsDeleting(true);
    try {
      if (previewMode) {
        const deleted = resetPreviewProfile();
        setProfile(deleted);
        setPreviewMode(false);
        setSettingsOpen(false);
        setConfirmDeleteOpen(false);
        setDeleteConfirmText("");
        setDeletePassword("");
        setFeedback({
          kind: "ok",
          text: "Preview account deleted and anonymised (name set to 'Deleted student').",
        });
        return;
      }

      const result = await deleteOwnAccountAction({
        confirmText: deleteConfirmText,
        password: deletePassword,
      });
      if (result?.status === "error") {
        setDeleteError(result.message ?? "Could not delete account.");
      }
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return <LoadingState label="Loading profile..." />;
  }

  const showGuestCard = !user && !previewMode;
  const academicParts = [
    savedFacultyName,
    savedDepartmentName,
    profile.level ? `${profile.level}L` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6 px-4 py-6 md:px-6">
      {!isSupabaseReady ? (
        <div
          role="status"
          className="rounded-[12px] bg-[var(--surface-info)] p-4 text-[14px] text-[var(--text)]"
        >
          <p className="font-semibold">Supabase dev keys not added yet</p>
          <p className="mt-1 text-[var(--text-soft)]">
            Copy <code>.env.example</code> to <code>.env.local</code> to test
            real accounts, or try the interactive profile preview below.
          </p>
          {!previewMode ? (
            <button
              type="button"
              onClick={startPreview}
              className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--brand-primary)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--bg)]"
            >
              Try interactive profile preview
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPreviewMode(false)}
              className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-4 text-[14px] text-[var(--text)]"
            >
              Exit preview mode
            </button>
          )}
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-[8px] px-3 py-2 text-[14px] ${
            feedback.kind === "error"
              ? "bg-[var(--surface-info)] text-[var(--status-urgent)]"
              : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {showGuestCard ? (
        <section className="rounded-[12px] border border-[var(--line)] p-5">
          <h1 className="text-[20px] font-semibold text-[var(--text)]">
            Guest mode
          </h1>
          <p className="mt-2 text-[15px] text-[var(--text-soft)]">
            Log in with your email to set up your profile, choose your home
            campus, post, comment, save, vote, follow, or report.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/login?next=%2Fme"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Log in
            </Link>
            <Link
              href="/signup?next=%2Fme"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              Create account
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* 1. Profile identity summary card (edit form collapsed by default) */}
          <section
            aria-labelledby="profile-identity-heading"
            className="rounded-[12px] border border-[var(--line)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[16px] font-semibold text-white"
                >
                  {getInitials(profile.displayName || "Student")}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1
                      id="profile-identity-heading"
                      className="truncate text-[20px] font-semibold text-[var(--text)]"
                    >
                      {profile.displayName.trim() || "Student"}
                    </h1>
                    {hasSavedEbsuBadge ? (
                      <span className="rounded-[6px] bg-[var(--brand-accent-tint)] px-2 py-0.5 text-[12px] font-semibold text-[var(--brand-accent-text)]">
                        EBSU student
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[13px] text-[var(--text-soft)]">
                    {APP_IDENTITY.institutionName}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--text)]">
                    {savedCampus ? (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: savedCampus.dotColorVar }}
                          aria-hidden="true"
                        />
                        {savedCampus.label}
                      </span>
                    ) : (
                      <span className="text-[var(--text-soft)]">Campus not set</span>
                    )}
                    {academicParts.length > 0 ? (
                      <>
                        <span className="text-[var(--text-soft)]">·</span>
                        <span className="text-[var(--text-soft)]">
                          {academicParts.join(" · ")}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              {!isEditingProfile ? (
                <button
                  type="button"
                  onClick={openEditProfile}
                  className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--brand-primary)] px-4 text-[14px] font-medium text-[var(--brand-primary)] hover:bg-[var(--surface-info)]"
                >
                  Edit profile
                </button>
              ) : null}
            </div>

            {previewMode ? (
              <p className="mt-3 text-[12px] text-[var(--text-soft)]">
                Interactive preview — changes are stored only in this browser.
              </p>
            ) : null}
          </section>

          {/* Dedicated Edit Profile panel (collapsed by default) */}
          {isEditingProfile ? (
            <section
              aria-labelledby="edit-profile-heading"
              className="rounded-[12px] border border-[var(--brand-primary)]/40 bg-[var(--bg)] p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="edit-profile-heading"
                  className="text-[16px] font-semibold text-[var(--text)]"
                >
                  Edit profile
                </h2>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={cancelEditProfile}
                  className="min-h-[44px] cursor-pointer px-2 text-[13px] font-medium text-[var(--text-soft)] hover:text-[var(--text)]"
                >
                  Cancel
                </button>
              </div>

              <form onSubmit={handleSave} className="mt-4 space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="profile-display-name"
                    className="block text-[14px] font-medium text-[var(--text)]"
                  >
                    Display name
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
                  />
                  <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                    Updating your display name refreshes it on your posts, comments, reviews, and named complaints. Anonymous complaints stay private.
                  </p>
                  {fieldErrors.displayName ? (
                    <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                      {fieldErrors.displayName}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="profile-campus"
                    className="block text-[14px] font-medium text-[var(--text)]"
                  >
                    Home campus
                  </label>
                  <select
                    id="profile-campus"
                    value={homeCampusId}
                    onChange={(e) => {
                      const nextCampus = e.target.value;
                      setHomeCampusId(nextCampus);
                      if (nextCampus !== homeCampusId) {
                        setFacultyId(null);
                        setDepartmentId(null);
                      }
                    }}
                    className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
                  >
                    <option value="">Not set</option>
                    {CAMPUSES.map((campus) => (
                      <option key={campus.id} value={campus.id}>
                        {campus.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[12px] text-[var(--text-soft)]">
                    Adds a My campus tab next to All in the feed.
                  </p>
                  {fieldErrors.homeCampusId ? (
                    <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                      {fieldErrors.homeCampusId}
                    </p>
                  ) : null}
                </div>

                <NameSuggestField
                  id="profile-faculty"
                  label="Faculty"
                  placeholder="Type your faculty (e.g. Science)"
                  disabled={!homeCampusId}
                  disabledReason="Pick your home campus first to see faculty suggestions."
                  records={campusFaculties}
                  selectedId={facultyId}
                  onSelect={(rec) => {
                    setFacultyId(rec?.id ?? null);
                    if (rec && departmentId) {
                      const currentDept = departments.find((d) => d.id === departmentId);
                      if (currentDept?.facultyId && currentDept.facultyId !== rec.id) {
                        setDepartmentId(null);
                      }
                    }
                  }}
                  onCreateNew={handleCreateFaculty}
                />

                <NameSuggestField
                  id="profile-department"
                  label="Department"
                  placeholder="Type your department (try: comp sci)"
                  disabled={!homeCampusId}
                  disabledReason="Pick your home campus first to see department suggestions."
                  records={campusDepartments}
                  selectedId={departmentId}
                  onSelect={(rec) => setDepartmentId(rec?.id ?? null)}
                  onCreateNew={handleCreateDepartment}
                />

                <div>
                  <label
                    htmlFor="profile-level"
                    className="block text-[14px] font-medium text-[var(--text)]"
                  >
                    Level
                  </label>
                  <select
                    id="profile-level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
                  >
                    <option value="">Not set</option>
                    {STUDY_LEVELS.map((lvl) => (
                      <option key={lvl} value={String(lvl)}>
                        {lvl}L
                      </option>
                    ))}
                  </select>
                  {fieldErrors.level ? (
                    <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                      {fieldErrors.level}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="profile-matric"
                    className="block text-[14px] font-medium text-[var(--text)]"
                  >
                    Matric number (optional)
                  </label>
                  <input
                    id="profile-matric"
                    type="text"
                    value={matricNumber}
                    onChange={(e) => setMatricNumber(e.target.value)}
                    maxLength={40}
                    placeholder="Adds an EBSU student badge"
                    className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
                  />
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                    <span>
                      Private — never shown to other students or admins. You can
                      remove it anytime.
                    </span>
                    {matricNumber ? (
                      <button
                        type="button"
                        onClick={() => setMatricNumber("")}
                        className="min-h-[44px] cursor-pointer px-1 font-medium text-[var(--brand-primary)] underline"
                      >
                        Remove matric number
                      </button>
                    ) : null}
                  </div>
                  {fieldErrors.matricNumber ? (
                    <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                      {fieldErrors.matricNumber}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSaving ? "Saving..." : "Save profile"}
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={cancelEditProfile}
                    className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {/* 2. Personal activity */}
          <section aria-labelledby="profile-activity-heading">
            <h2
              id="profile-activity-heading"
              className="text-[16px] font-semibold text-[var(--text)]"
            >
              My activity
            </h2>
            <ul className="mt-2 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              <li>
                <Link
                  href="/me/posts"
                  className="flex min-h-[48px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
                >
                  <span>My posts</span>
                  <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/me/saved"
                  className="flex min-h-[48px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
                >
                  <span>Saved</span>
                  <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/me/complaints"
                  className="flex min-h-[48px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
                >
                  <span>My complaints</span>
                  <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
                </Link>
              </li>
              {followEntrySlot ? <li>{followEntrySlot}</li> : null}
            </ul>
          </section>

          {/* 3. Role consoles (shown only when authorized) */}
          {adminEntrySlot || moderatorEntrySlot ? (
            <section aria-labelledby="profile-consoles-heading" className="space-y-2">
              <h2
                id="profile-consoles-heading"
                className="text-[16px] font-semibold text-[var(--text)]"
              >
                Moderation
              </h2>
              {adminEntrySlot ? <div>{adminEntrySlot}</div> : null}
              {moderatorEntrySlot ? <div>{moderatorEntrySlot}</div> : null}
            </section>
          ) : null}

          {/* 4. Account settings, privacy & Danger Zone (collapsed by default) */}
          <section aria-labelledby="profile-settings-heading" className="space-y-3">
            <button
              type="button"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
              className="flex min-h-[48px] w-full cursor-pointer items-center justify-between rounded-[10px] border border-[var(--line)] px-4 text-left text-[15px] font-semibold text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              <span id="profile-settings-heading">Account settings &amp; privacy</span>
              <span className="text-[13px] font-normal text-[var(--text-soft)]">
                {settingsOpen ? "Hide" : "Manage"}
              </span>
            </button>

            {settingsOpen ? (
              <div className="space-y-4 rounded-[12px] border border-[var(--line)] p-4">
                <div className="space-y-1 text-[14px]">
                  <p className="font-medium text-[var(--text)]">Account email</p>
                  <p className="text-[var(--text-soft)]">
                    {previewMode
                      ? "Interactive preview (no account email)"
                      : (user?.email ?? "Unavailable")}
                  </p>
                  <p className="text-[12px] text-[var(--text-soft)]">
                    Private — never displayed on the public feed or posts.
                  </p>
                </div>

                <div className="space-y-2 border-t border-[var(--line)] pt-4 text-[13px] text-[var(--text-soft)]">
                  <p className="text-[14px] font-medium text-[var(--text)]">
                    Privacy &amp; security
                  </p>
                  <p>
                    Your display name is shown on public posts, comments, reviews, and named complaints. Your matric number stays private and only controls the EBSU student badge.
                  </p>
                  <Link
                    href="/forgot-password"
                    className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-[var(--brand-primary)] underline"
                  >
                    Reset password
                  </Link>
                </div>

                {!previewMode ? (
                  <form action={signOutAction} className="border-t border-[var(--line)] pt-4">
                    <button
                      type="submit"
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
                    >
                      Log out
                    </button>
                  </form>
                ) : null}

                {/* Danger Zone — tucked inside Account settings */}
                <div className="space-y-2 rounded-[10px] border border-[var(--status-urgent)]/40 bg-[var(--surface-urgent)]/50 p-4">
                  <h3 className="text-[14px] font-semibold text-[var(--status-urgent)]">
                    Danger Zone
                  </h3>
                  <p className="text-[13px] text-[var(--text-soft)]">
                    Deleting your account anonymises your profile as{" "}
                    <strong>Deleted student</strong>, clears your campus/department details and optional matric number, deletes your saved items, and signs you out. Historical audit records may remain for safety. Removing the login email row from Auth requires server-side admin cleanup when configured.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteConfirmText("");
                      setDeletePassword("");
                      setConfirmDeleteOpen(true);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--status-urgent)] bg-[var(--bg)] px-4 text-[14px] font-medium text-[var(--status-urgent)] hover:bg-[var(--surface-urgent)]"
                  >
                    Delete account
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </>
      )}

      <section aria-labelledby="me-links-heading">
        <h2
          id="me-links-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          About &amp; policies
        </h2>
        <ul className="mt-2 divide-y divide-[var(--line)] border-y border-[var(--line)]">
          <li>
            <Link
              href="/about"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>About {APP_IDENTITY.name}</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
          <li>
            <Link
              href="/terms"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>Terms of Use (draft)</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
          <li>
            <Link
              href="/privacy"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>Privacy Policy (draft)</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
        </ul>
      </section>

      {showHomeCampusPrompt ? (
        <HomeCampusPrompt
          onSelectCampus={async (campusId) => {
            setHomeCampusId(campusId);
            if (previewMode) {
              const next = {
                ...profile,
                homeCampusId: campusId,
                homeCampusPromptDismissed: true,
              };
              savePreviewProfile(next);
              setProfile(next);
              return;
            }
            const res = await setHomeCampusPromptAction(campusId, false);
            if (res.status === "success") {
              setProfile((prev) => ({
                ...prev,
                homeCampusId: campusId,
                homeCampusPromptDismissed: true,
              }));
            }
          }}
          onSkip={async () => {
            if (previewMode) {
              const next = { ...profile, homeCampusPromptDismissed: true };
              savePreviewProfile(next);
              setProfile(next);
              return;
            }
            await setHomeCampusPromptAction(null, true);
            setProfile((prev) => ({ ...prev, homeCampusPromptDismissed: true }));
          }}
        />
      ) : null}

      {confirmDeleteOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          onClick={closeDeleteDialog}
        >
          <form
            onSubmit={handleDeleteAccount}
            className="w-full max-w-md space-y-4 rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2
                id="delete-account-title"
                className="text-[18px] font-semibold text-[var(--status-urgent)]"
              >
                Delete your account?
              </h2>
              <p className="mt-2 text-[14px] text-[var(--text-soft)]">
                Your profile details and saved items will be cleared, and your
                public name across past posts, comments, reviews, and complaints
                becomes <strong>Deleted student</strong>. Your contributions stay
                visible under that label, and this cannot be undone. Your login
                email and authentication record are handled as described in the{" "}
                <a href="/privacy" className="underline">
                  Privacy Policy
                </a>
                .
              </p>
            </div>

            {deleteError ? (
              <p
                role="alert"
                className="rounded-[8px] bg-[var(--surface-urgent)] px-3 py-2 text-[13px] font-medium text-[var(--status-urgent)]"
              >
                {deleteError}
              </p>
            ) : null}

            <div>
              <label
                htmlFor="delete-confirm-text"
                className="block text-[14px] font-medium text-[var(--text)]"
              >
                Type <code>DELETE</code> to confirm
              </label>
              <input
                id="delete-confirm-text"
                type="text"
                autoComplete="off"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
              />
            </div>

            {!previewMode ? (
              <div>
                <label
                  htmlFor="delete-password"
                  className="block text-[14px] font-medium text-[var(--text)]"
                >
                  Current password
                </label>
                <input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={
                  isDeleting ||
                  deleteConfirmText.trim() !== "DELETE" ||
                  (!previewMode && !deletePassword)
                }
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isDeleting ? "Deleting..." : "Confirm account deletion"}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={closeDeleteDialog}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
