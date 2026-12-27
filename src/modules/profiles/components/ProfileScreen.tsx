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

/**
 * Step 3 Profile screen (Me tab).
 * - Uses Supabase + RLS when .env.local is configured.
 * - Offers an optional local preview editor when .env.local is absent so
 *   the owner can verify duplicate suggestions, EBSU badge, home campus prompt,
 *   and account deletion right away.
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

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [homeCampusId, setHomeCampusId] = useState<string>(profile.homeCampusId ?? "");
  const [facultyId, setFacultyId] = useState<string | null>(profile.facultyId);
  const [departmentId, setDepartmentId] = useState<string | null>(profile.departmentId);
  const [level, setLevel] = useState<string>(profile.level ? String(profile.level) : "");
  const [matricNumber, setMatricNumber] = useState<string>(profile.matricNumber ?? "");

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Sync local preview store when preview mode is toggled on.
  const startPreview = () => {
    const loadedProfile = loadPreviewProfile();
    const safeProfile = loadedProfile.isDeleted ? DEFAULT_PREVIEW_PROFILE : loadedProfile;
    setProfile(safeProfile);
    setDisplayName(safeProfile.displayName);
    setHomeCampusId(safeProfile.homeCampusId ?? "");
    setFacultyId(safeProfile.facultyId);
    setDepartmentId(safeProfile.departmentId);
    setLevel(safeProfile.level ? String(safeProfile.level) : "");
    setMatricNumber(safeProfile.matricNumber ?? "");
    setFaculties(loadPreviewFaculties());
    setDepartments(loadPreviewDepartments());
    setFeedback(null);
    setFieldErrors({});
    setPreviewMode(true);
  };

  useEffect(() => {
    if (!confirmDeleteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmDeleteOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDeleteOpen]);

  const campusFaculties = useMemo(
    () => (homeCampusId ? faculties.filter((f) => f.campusId === homeCampusId) : []),
    [faculties, homeCampusId]
  );
  const campusDepartments = useMemo(() => {
    if (!homeCampusId) return [];
    const onCampus = departments.filter((d) => d.campusId === homeCampusId);
    if (!facultyId) return onCampus;
    // Show departments under selected faculty first, then others on campus to catch dupes.
    const sameFac = onCampus.filter((d) => d.facultyId === facultyId);
    const others = onCampus.filter((d) => d.facultyId !== facultyId);
    return [...sameFac, ...others];
  }, [departments, homeCampusId, facultyId]);

  const hasEbsuBadge = matricNumber.trim().length >= 4;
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
        setFeedback({
          kind: "ok",
          text: "Saved in local preview. Once Supabase dev keys are added, this saves to the database.",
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

      setProfile((prev) => ({
        ...prev,
        displayName: check.displayName,
        homeCampusId: check.homeCampusId,
        facultyId,
        departmentId,
        level: check.level,
        matricNumber: check.matricNumber,
        homeCampusPromptDismissed: true,
      }));
      setFeedback({ kind: "ok", text: "Profile saved." });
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

  const handleDeleteAccount = async () => {
    setIsDeleting(true);
    try {
      if (previewMode) {
        const deleted = resetPreviewProfile();
        setProfile(deleted);
        setPreviewMode(false);
        setConfirmDeleteOpen(false);
        setFeedback({
          kind: "ok",
          text: "Preview account deleted and anonymised (name set to 'Deleted student').",
        });
        return;
      }

      const result = await deleteOwnAccountAction();
      if (result?.status === "error") {
        setFeedback({ kind: "error", text: result.message ?? "Could not delete account." });
        setConfirmDeleteOpen(false);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return <LoadingState label="Loading profile..." />;
  }

  const showGuestCard = !user && !previewMode;

  return (
    <div className="space-y-6 px-4 py-6">
      {!isSupabaseReady ? (
        <div
          role="status"
          className="rounded-[12px] bg-[var(--surface-info)] p-4 text-[15px] text-[var(--text)]"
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
              className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--brand-primary)] px-4 text-[15px] font-medium text-[var(--brand-primary)] hover:bg-[var(--bg)]"
            >
              Try interactive profile preview
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPreviewMode(false)}
              className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-4 text-[15px] text-[var(--text)]"
            >
              Exit preview mode
            </button>
          )}
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-[8px] px-3 py-2 text-[15px] ${
            feedback.kind === "error"
              ? "bg-[var(--surface-info)] text-[var(--status-urgent)]"
              : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {showGuestCard ? (
        <section className="rounded-[12px] border border-[var(--line)] p-4">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Guest mode
          </h1>
          <p className="mt-2 text-[15px] text-[var(--text-soft)]">
            Log in with your email to set up your profile, choose your home
            campus, post, comment, save, vote, follow, or report.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <Link
              href="/login?next=%2Fme"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Log in
            </Link>
            <Link
              href="/signup?next=%2Fme"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              Create account
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="rounded-[12px] border border-[var(--line)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-[18px] font-semibold text-[var(--text)]">
                  {displayName.trim() || "Your profile"}
                </h1>
                <p className="text-[12px] text-[var(--text-soft)]">
                  {previewMode ? "Interactive preview (browser only)" : user?.email}
                </p>
              </div>
              {hasEbsuBadge ? (
                <span className="rounded-[8px] bg-[var(--brand-accent-tint)] px-3 py-1 text-[12px] font-semibold text-[var(--brand-accent-text)]">
                  EBSU student
                </span>
              ) : null}
            </div>

            <form onSubmit={handleSave} className="mt-5 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-[15px] font-medium text-[var(--text)]"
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
                {fieldErrors.displayName ? (
                  <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
                    {fieldErrors.displayName}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="profile-campus"
                  className="block text-[15px] font-medium text-[var(--text)]"
                >
                  Home campus
                </label>
                <select
                  id="profile-campus"
                  value={homeCampusId}
                  onChange={(e) => {
                    const nextCampus = e.target.value;
                    setHomeCampusId(nextCampus);
                    // Reset linked faculty/dept when switching campuses so links stay valid.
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
                  className="block text-[15px] font-medium text-[var(--text)]"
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
                  className="block text-[15px] font-medium text-[var(--text)]"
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

              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving ? "Saving..." : "Save profile"}
              </button>
            </form>
          </section>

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
                  <span aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/me/saved"
                  className="flex min-h-[48px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
                >
                  <span>Saved</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            {!previewMode ? (
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
                >
                  Log out
                </button>
              </form>
            ) : null}

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--status-urgent)] hover:bg-[var(--surface-info)]"
            >
              Delete my account
            </button>
          </section>
        </>
      )}

      {followEntrySlot ? <div>{followEntrySlot}</div> : null}
      {adminEntrySlot ? <div>{adminEntrySlot}</div> : null}
      {moderatorEntrySlot ? <div>{moderatorEntrySlot}</div> : null}

      <section aria-labelledby="me-links-heading">
        <h2
          id="me-links-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          About & policies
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
          onClick={() => setConfirmDeleteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="delete-account-title"
              className="text-[18px] font-semibold text-[var(--status-urgent)]"
            >
              Delete your account?
            </h2>
            <p className="mt-2 text-[15px] text-[var(--text-soft)]">
              This removes your profile and saved items and anonymises your
              posts and comments as Deleted student. This action cannot be
              undone.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteAccount}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
              >
                {isDeleting ? "Deleting..." : "Yes, delete my account"}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
