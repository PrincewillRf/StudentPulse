import { describe, expect, it } from "vitest";
import {
  filterByAdminCampusScope,
  formatAdminScopeBanner,
  truncatePreview,
} from "./admin-utils";

describe("admin scope banner & campus scoping", () => {
  it("formats moderator and scoped admin banners clearly", () => {
    expect(
      formatAdminScopeBanner({
        role: "moderator",
        campuses: ["all"],
        modules: ["all"],
      })
    ).toBe("Scope: All campuses · All modules (Moderator)");

    expect(
      formatAdminScopeBanner({
        role: "admin",
        campuses: ["permsite", "ishieke"],
        modules: ["feed", "reports"],
      })
    ).toBe("Scope: Permsite, Ishieke · Modules: feed, reports");
  });

  it("blocks out-of-scope campuses for admins while moderators see all", () => {
    const items = [
      { id: "1", campusId: "permsite" },
      { id: "2", campusId: "cas" },
      { id: "3", campusId: null },
    ];

    const adminScope = {
      role: "admin" as const,
      campuses: ["permsite"],
      modules: ["reports"],
    };
    expect(filterByAdminCampusScope(items, adminScope).map((i) => i.id)).toEqual(["1"]);

    const modScope = {
      role: "moderator" as const,
      campuses: ["all"],
      modules: ["all"],
    };
    expect(filterByAdminCampusScope(items, modScope)).toHaveLength(3);
  });

  it("truncates long queue preview strings cleanly", () => {
    expect(truncatePreview(null)).toBe("(No text preview available)");
    expect(truncatePreview("Short preview")).toBe("Short preview");
    const long = "a".repeat(120);
    expect(truncatePreview(long, 50).length).toBe(50);
  });
});
