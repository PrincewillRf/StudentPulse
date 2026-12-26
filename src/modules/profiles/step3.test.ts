import { describe, expect, it } from "vitest";
import {
  findExactDuplicate,
  normalizeName,
  suggestMatchingNames,
} from "./name-matching";
import {
  isValidCampusId,
  parseStudyLevel,
  validateNewNameRecord,
  validateProfileInput,
} from "./validation";
import type { DepartmentRecord } from "./types";

const SAMPLE_DEPARTMENTS: DepartmentRecord[] = [
  {
    id: "d1",
    campusId: "permsite",
    facultyId: "f1",
    name: "Computer Science",
    normalizedName: "computer science",
    reviewStatus: "reviewed",
  },
  {
    id: "d2",
    campusId: "permsite",
    facultyId: "f1",
    name: "Biochemistry",
    normalizedName: "biochemistry",
    reviewStatus: "reviewed",
  },
  {
    id: "d3",
    campusId: "permsite",
    facultyId: "f2",
    name: "Accountancy",
    normalizedName: "accountancy",
    reviewStatus: "reviewed",
  },
  {
    id: "d4",
    campusId: "permsite",
    facultyId: "f1",
    name: "Microbiology",
    normalizedName: "microbiology",
    reviewStatus: "unreviewed",
  },
];

describe("profiles name normalization & duplicate suggestions", () => {
  it("normalizes punctuation, case, and extra spaces consistently", () => {
    expect(normalizeName("  Computer   Science! ")).toBe("computer science");
    expect(normalizeName("Comp. Sci.")).toBe("comp sci");
  });

  it("suggests Computer Science when a student types 'comp sci' or 'csc'", () => {
    const compSciMatches = suggestMatchingNames("comp sci", SAMPLE_DEPARTMENTS);
    expect(compSciMatches.length).toBeGreaterThan(0);
    expect(compSciMatches[0].record.name).toBe("Computer Science");

    const cscMatches = suggestMatchingNames("csc", SAMPLE_DEPARTMENTS);
    expect(cscMatches.length).toBeGreaterThan(0);
    expect(cscMatches[0].record.name).toBe("Computer Science");
  });

  it("suggests Accountancy when typing 'acct' and Biochemistry for 'biochem'", () => {
    expect(suggestMatchingNames("acct", SAMPLE_DEPARTMENTS)[0]?.record.name).toBe(
      "Accountancy"
    );
    expect(
      suggestMatchingNames("biochem", SAMPLE_DEPARTMENTS)[0]?.record.name
    ).toBe("Biochemistry");
  });

  it("detects exact duplicates regardless of case or punctuation", () => {
    expect(findExactDuplicate("computer   SCIENCE!", SAMPLE_DEPARTMENTS)?.id).toBe(
      "d1"
    );
    expect(findExactDuplicate("Industrial Physics", SAMPLE_DEPARTMENTS)).toBeNull();
  });

  it("returns empty suggestions for very short queries", () => {
    expect(suggestMatchingNames("c", SAMPLE_DEPARTMENTS)).toEqual([]);
    expect(suggestMatchingNames("", SAMPLE_DEPARTMENTS)).toEqual([]);
  });
});

describe("profiles validation rules", () => {
  it("validates campuses and study levels (100 to 500)", () => {
    expect(isValidCampusId("permsite")).toBe(true);
    expect(isValidCampusId("invalid")).toBe(false);
    expect(parseStudyLevel("300")).toBe(300);
    expect(parseStudyLevel("600")).toBeNull();
    expect(parseStudyLevel(null)).toBeNull();
  });

  it("validates profile fields including optional matric number", () => {
    const valid = validateProfileInput({
      displayName: "  Ada Obi  ",
      homeCampusId: "permsite",
      level: "200",
      matricNumber: "EBSU/2023/12345",
    });
    expect(valid).toEqual({
      ok: true,
      displayName: "Ada Obi",
      homeCampusId: "permsite",
      level: 200,
      matricNumber: "EBSU/2023/12345",
    });

    const bad = validateProfileInput({
      displayName: "A",
      homeCampusId: "moon",
      level: "900",
      matricNumber: "<script>",
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.fieldErrors.displayName).toBeTruthy();
      expect(bad.fieldErrors.homeCampusId).toBeTruthy();
      expect(bad.fieldErrors.level).toBeTruthy();
      expect(bad.fieldErrors.matricNumber).toBeTruthy();
    }
  });

  it("validates new crowdsourced faculty/department names", () => {
    expect(validateNewNameRecord("  Mass   Communication ").ok).toBe(true);
    expect(validateNewNameRecord("a").ok).toBe(false);
    expect(validateNewNameRecord("!!!").ok).toBe(false);
  });
});
