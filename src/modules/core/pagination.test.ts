import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_LIMIT,
  LIST_LIMITS,
  MAX_PAGE_LIMIT,
  clampLimit,
  clampOffset,
  hasMorePage,
  pageToOffset,
} from "./pagination";

describe("pagination helpers", () => {
  it("falls back for missing or invalid limits", () => {
    expect(clampLimit(undefined, 120)).toBe(120);
    expect(clampLimit(null, 120)).toBe(120);
    expect(clampLimit(Number.NaN, 120)).toBe(120);
    expect(clampLimit(0, 120)).toBe(120);
    expect(clampLimit(-5, 120)).toBe(120);
    expect(clampLimit(2.9, 120)).toBe(2);
  });

  it("caps oversized limits at the hard maximum", () => {
    expect(clampLimit(10_000, 50)).toBe(MAX_PAGE_LIMIT);
    expect(clampLimit(300, 120, 150)).toBe(150);
  });

  it("keeps known pilot list caps within the hard maximum", () => {
    expect(LIST_LIMITS.placesDirectory).toBeLessThanOrEqual(MAX_PAGE_LIMIT);
    expect(LIST_LIMITS.complaintsPublic).toBeLessThanOrEqual(MAX_PAGE_LIMIT);
    expect(LIST_LIMITS.complaintsMine).toBeLessThanOrEqual(MAX_PAGE_LIMIT);
    expect(DEFAULT_PAGE_LIMIT).toBeGreaterThan(0);
  });

  it("clamps offsets and converts pages", () => {
    expect(clampOffset(undefined)).toBe(0);
    expect(clampOffset(-12)).toBe(0);
    expect(clampOffset(45.9)).toBe(45);
    expect(pageToOffset(1, 20)).toBe(0);
    expect(pageToOffset(3, 20)).toBe(40);
    expect(pageToOffset(0, 20)).toBe(0);
  });

  it("detects another page from a limit+1 fetch", () => {
    expect(hasMorePage(21, 20)).toBe(true);
    expect(hasMorePage(20, 20)).toBe(false);
    expect(hasMorePage(0, 20)).toBe(false);
  });
});
