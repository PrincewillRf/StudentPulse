import { describe, expect, it } from "vitest";
import {
  buildShareUrl,
  formatShareExcerpt,
  isSafeSharePath,
} from "./share-utils";

describe("Stage 1 share helpers (GAP-02)", () => {
  it("accepts clean single-slash relative paths only", () => {
    expect(isSafeSharePath("/posts/abc-123")).toBe(true);
    expect(isSafeSharePath("/places/p1")).toBe(true);
    expect(isSafeSharePath("/transport/permsite-ishieke")).toBe(true);
    expect(isSafeSharePath("//evil.example/x")).toBe(false);
    expect(isSafeSharePath("https://evil.example/x")).toBe(false);
    expect(isSafeSharePath("javascript:alert(1)")).toBe(false);
    expect(isSafeSharePath("/posts/ok\r\nSet-Cookie: bad")).toBe(false);
  });

  it("builds absolute URLs from safe origins and relative paths", () => {
    expect(buildShareUrl("https://studentpulse.ng/", "/posts/42")).toBe(
      "https://studentpulse.ng/posts/42"
    );
    expect(buildShareUrl("https://studentpulse.ng", "//evil.example")).toBeNull();
    expect(buildShareUrl("javascript:alert(1)", "/posts/42")).toBeNull();
  });

  it("collapses whitespace and truncates excerpts neatly on word boundaries", () => {
    expect(formatShareExcerpt("  Hello\n  world   from  EBSU  ", 80)).toBe(
      "Hello world from EBSU"
    );
    const long =
      "CSC 201 continuous assessment test is scheduled for Monday at 9am inside Science Auditorium bring your ID card";
    const cut = formatShareExcerpt(long, 60);
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cut.endsWith("…")).toBe(true);
    expect(formatShareExcerpt("   ")).toBe("");
  });
});
