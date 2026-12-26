import type { DepartmentRecord, FacultyRecord, UserProfile } from "./types";

/**
 * Local preview state used ONLY when .env.local (Supabase) is not connected.
 * Lets the owner test Step 3 end-to-end (suggestions, "EBSU student" badge,
 * home campus prompt -> "My campus" tab, and account deletion) right away.
 * Never stores passwords or secrets.
 */

export const PREVIEW_PROFILE_KEY = "studentpulse_preview_profile_v1";
export const PREVIEW_FACULTIES_KEY = "studentpulse_preview_faculties_v1";
export const PREVIEW_DEPARTMENTS_KEY = "studentpulse_preview_departments_v1";

export const SEED_PREVIEW_FACULTIES: FacultyRecord[] = [
  {
    id: "fac-sci-perm",
    campusId: "permsite",
    name: "Faculty of Science",
    normalizedName: "faculty of science",
    reviewStatus: "reviewed",
  },
  {
    id: "fac-mgt-perm",
    campusId: "permsite",
    name: "Faculty of Management Sciences",
    normalizedName: "faculty of management sciences",
    reviewStatus: "reviewed",
  },
  {
    id: "fac-edu-ish",
    campusId: "ishieke",
    name: "Faculty of Education",
    normalizedName: "faculty of education",
    reviewStatus: "reviewed",
  },
  {
    id: "fac-med-presco",
    campusId: "presco",
    name: "Faculty of Basic Medical Sciences",
    normalizedName: "faculty of basic medical sciences",
    reviewStatus: "reviewed",
  },
  {
    id: "fac-agri-cas",
    campusId: "cas",
    name: "Faculty of Agriculture and Natural Resources Management",
    normalizedName: "faculty of agriculture and natural resources management",
    reviewStatus: "reviewed",
  },
];

export const SEED_PREVIEW_DEPARTMENTS: DepartmentRecord[] = [
  {
    id: "dept-csc-perm",
    campusId: "permsite",
    facultyId: "fac-sci-perm",
    name: "Computer Science",
    normalizedName: "computer science",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-bch-perm",
    campusId: "permsite",
    facultyId: "fac-sci-perm",
    name: "Biochemistry",
    normalizedName: "biochemistry",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-mcb-perm",
    campusId: "permsite",
    facultyId: "fac-sci-perm",
    name: "Microbiology",
    normalizedName: "microbiology",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-acc-perm",
    campusId: "permsite",
    facultyId: "fac-mgt-perm",
    name: "Accountancy",
    normalizedName: "accountancy",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-edu-ish",
    campusId: "ishieke",
    facultyId: "fac-edu-ish",
    name: "Science Education",
    normalizedName: "science education",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-med-presco",
    campusId: "presco",
    facultyId: "fac-med-presco",
    name: "Medicine and Surgery",
    normalizedName: "medicine and surgery",
    reviewStatus: "reviewed",
  },
  {
    id: "dept-agri-cas",
    campusId: "cas",
    facultyId: "fac-agri-cas",
    name: "Agricultural Economics",
    normalizedName: "agricultural economics",
    reviewStatus: "reviewed",
  },
];

export const DEFAULT_PREVIEW_PROFILE: UserProfile = {
  userId: "preview-user",
  displayName: "Preview Student",
  homeCampusId: null,
  facultyId: null,
  departmentId: null,
  level: null,
  matricNumber: null,
  homeCampusPromptDismissed: false,
  isDeleted: false,
  lastActiveAt: null,
};

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors in preview mode.
  }
}

export function loadPreviewProfile(): UserProfile {
  return safeReadJson<UserProfile>(PREVIEW_PROFILE_KEY, DEFAULT_PREVIEW_PROFILE);
}

export function savePreviewProfile(profile: UserProfile): void {
  safeWriteJson(PREVIEW_PROFILE_KEY, profile);
}

export function loadPreviewFaculties(): FacultyRecord[] {
  return safeReadJson<FacultyRecord[]>(PREVIEW_FACULTIES_KEY, SEED_PREVIEW_FACULTIES);
}

export function savePreviewFaculties(records: FacultyRecord[]): void {
  safeWriteJson(PREVIEW_FACULTIES_KEY, records);
}

export function loadPreviewDepartments(): DepartmentRecord[] {
  return safeReadJson<DepartmentRecord[]>(
    PREVIEW_DEPARTMENTS_KEY,
    SEED_PREVIEW_DEPARTMENTS
  );
}

export function savePreviewDepartments(records: DepartmentRecord[]): void {
  safeWriteJson(PREVIEW_DEPARTMENTS_KEY, records);
}

export function resetPreviewProfile(): UserProfile {
  const deleted: UserProfile = {
    ...DEFAULT_PREVIEW_PROFILE,
    displayName: "Deleted student",
    isDeleted: true,
  };
  savePreviewProfile(deleted);
  return deleted;
}
