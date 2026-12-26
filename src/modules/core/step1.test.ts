import { describe, expect, it } from "vitest";
import { CAMPUSES, DEFAULT_FEED_TAB } from "./config";
import { buildAuthLink, sanitizeReturnPath } from "./redirect";
import {
  validateEmail,
  validateLoginInput,
  validateSignUpInput,
} from "./validation";

describe("sanitizeReturnPath (open-redirect guard)", () => {
  it("allows safe relative in-app paths", () => {
    expect(sanitizeReturnPath("/")).toBe("/");
    expect(sanitizeReturnPath("/places")).toBe("/places");
    expect(sanitizeReturnPath("/me?tab=saved")).toBe("/me?tab=saved");
    expect(sanitizeReturnPath("/transport#permsite-ishieke")).toBe(
      "/transport#permsite-ishieke"
    );
  });

  it("blocks external, protocol-relative, backslash, and control-char URLs", () => {
    expect(sanitizeReturnPath("https://evil.example")).toBe("/");
    expect(sanitizeReturnPath("http://evil.example/login")).toBe("/");
    expect(sanitizeReturnPath("//evil.example/steal")).toBe("/");
    expect(sanitizeReturnPath("/\\evil.example")).toBe("/");
    expect(sanitizeReturnPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeReturnPath("/ok\r\nSet-Cookie: evil=1")).toBe("/");
    expect(sanitizeReturnPath("")).toBe("/");
    expect(sanitizeReturnPath(null)).toBe("/");
    expect(sanitizeReturnPath(undefined)).toBe("/");
  });

  it("builds safe auth links preserving return location", () => {
    expect(buildAuthLink("/login", "/")).toBe("/login");
    expect(buildAuthLink("/login", "/places?campus=cas")).toBe(
      "/login?next=%2Fplaces%3Fcampus%3Dcas"
    );
    expect(buildAuthLink("/signup", "//evil.example")).toBe("/signup");
  });
});

describe("Step 1 auth input validation", () => {
  it("accepts valid email addresses and rejects malformed ones", () => {
    expect(validateEmail("student@example.com")).toBeNull();
    expect(validateEmail("bad-email")).not.toBeNull();
    expect(validateEmail("")).not.toBeNull();
  });

  it("requires Terms acceptance and min password length on sign-up", () => {
    const missingTerms = validateSignUpInput({
      email: "student@example.com",
      password: "strongpassword",
      acceptedTerms: false,
    });
    expect(missingTerms.ok).toBe(false);
    if (!missingTerms.ok) {
      expect(missingTerms.fieldErrors.acceptedTerms).toBeTruthy();
    }

    const shortPassword = validateSignUpInput({
      email: "student@example.com",
      password: "short",
      acceptedTerms: true,
    });
    expect(shortPassword.ok).toBe(false);
    if (!shortPassword.ok) {
      expect(shortPassword.fieldErrors.password).toBeTruthy();
    }

    const valid = validateSignUpInput({
      email: "  Student@Example.com ",
      password: "strongpassword",
      acceptedTerms: true,
    });
    expect(valid).toEqual({ ok: true, email: "student@example.com" });
  });

  it("validates login credentials", () => {
    expect(
      validateLoginInput({ email: "student@example.com", password: "x" }).ok
    ).toBe(true);
    expect(
      validateLoginInput({ email: "bad", password: "" }).ok
    ).toBe(false);
  });
});

describe("Step 1 campus defaults", () => {
  it("defaults feed tab to all and lists the four EBSU campuses", () => {
    expect(DEFAULT_FEED_TAB).toBe("all");
    expect(CAMPUSES.map((c) => c.label)).toEqual([
      "Permsite",
      "Ishieke",
      "Presco",
      "CAS",
    ]);
  });
});
