import { CAMPUSES } from "@/modules/core/config";
import { normalizeName } from "./name-matching";
import { STUDY_LEVELS, type StudyLevel } from "./types";

const VALID_CAMPUS_IDS = new Set(CAMPUSES.map((c) => c.id));

export function isValidCampusId(value: string | null | undefined): boolean {
  if (!value) return false;
  return VALID_CAMPUS_IDS.has(value);
}

export function parseStudyLevel(raw: string | null | undefined): StudyLevel | null {
  if (!raw) return null;
  const num = Number(raw);
  if ((STUDY_LEVELS as readonly number[]).includes(num)) {
    return num as StudyLevel;
  }
  return null;
}

export function validateProfileInput(input: {
  displayName: string;
  homeCampusId: string | null;
  level: string | null;
  matricNumber: string | null;
}):
  | {
      ok: true;
      displayName: string;
      homeCampusId: string | null;
      level: StudyLevel | null;
      matricNumber: string | null;
    }
  | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  const displayName = input.displayName.trim().replace(/\s+/g, " ");
  if (displayName.length < 2) {
    fieldErrors.displayName = "Display name must be at least 2 characters.";
  } else if (displayName.length > 60) {
    fieldErrors.displayName = "Display name must be 60 characters or fewer.";
  }

  const campusTrimmed = input.homeCampusId?.trim() || null;
  if (campusTrimmed && !isValidCampusId(campusTrimmed)) {
    fieldErrors.homeCampusId = "Select one of the four EBSU campuses.";
  }

  const levelTrimmed = input.level?.trim() || null;
  const parsedLevel = levelTrimmed ? parseStudyLevel(levelTrimmed) : null;
  if (levelTrimmed && parsedLevel === null) {
    fieldErrors.level = "Choose a level between 100 and 500.";
  }

  const matricTrimmed = input.matricNumber?.trim() || null;
  if (matricTrimmed) {
    if (matricTrimmed.length < 4 || matricTrimmed.length > 40) {
      fieldErrors.matricNumber =
        "Matric number must be between 4 and 40 characters.";
    } else if (!/^[a-zA-Z0-9/\-.\s]+$/.test(matricTrimmed)) {
      fieldErrors.matricNumber =
        "Matric number may only contain letters, numbers, slashes, dots, or hyphens.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    displayName,
    homeCampusId: campusTrimmed,
    level: parsedLevel,
    matricNumber: matricTrimmed,
  };
}

export function validateNewNameRecord(raw: string):
  | { ok: true; name: string; normalizedName: string }
  | { ok: false; error: string } {
  const name = raw.trim().replace(/\s+/g, " ");
  const normalizedName = normalizeName(name);

  if (name.length < 2 || normalizedName.length < 2) {
    return { ok: false, error: "Enter at least 2 letters or numbers." };
  }
  if (name.length > 120) {
    return { ok: false, error: "Name must be 120 characters or fewer." };
  }
  return { ok: true, name, normalizedName };
}
