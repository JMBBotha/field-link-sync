import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  UNIT_CONTENT_FILTERS,
  countUnitContent,
  filterUnitContent,
  hasReviewPhoto,
  matchesUnitContentFilter,
  unitContentEmptyMessage,
  unitContentTabForRow,
  type UnitContentReviewRow,
} from "./unitContentReview";

const photo = (status: string, image_url: string | null = "https://cdn.example/unit.png", extra: Partial<UnitContentReviewRow> = {}): UnitContentReviewRow => ({
  status,
  image_url,
  ...extra,
});

describe("unit content review tabs", () => {
  const rows: UnitContentReviewRow[] = [
    photo("draft", "https://cdn.example/a.png"),
    photo("draft", null),
    photo("draft", "  "),
    photo("draft", null),
    photo("failed", null),
    photo("failed", "https://cdn.example/b.png"),
    photo("approved", "https://cdn.example/c.png"),
    photo("approved", null),
  ];

  it("treats a non-blank image_url as the only review photo", () => {
    expect(hasReviewPhoto({ image_url: "https://cdn.example/a.png" })).toBe(true);
    expect(hasReviewPhoto({ image_url: "/product-media/seed/ar70.png" })).toBe(true);
    expect(hasReviewPhoto({ image_url: null })).toBe(false);
    expect(hasReviewPhoto({ image_url: undefined })).toBe(false);
    expect(hasReviewPhoto({ image_url: "   " })).toBe(false);
    expect(hasReviewPhoto(null)).toBe(false);
  });

  it("counts and lists the same rows for every tab", () => {
    expect(countUnitContent(rows)).toEqual({ todo: 2, needs_photo: 4, approved: 2, all: 8 });
    for (const filter of UNIT_CONTENT_FILTERS) {
      const listed = filterUnitContent(rows, filter);
      expect(listed).toHaveLength(countUnitContent(rows)[filter]);
      expect(listed.every((row) => matchesUnitContentFilter(row, filter))).toBe(true);
      const outside = rows.filter((row) => !matchesUnitContentFilter(row, filter));
      expect(outside.some((row) => listed.includes(row))).toBe(false);
    }
  });

  it("leaves photo-less drafts out of To approve, including a cutout with no stored image", () => {
    const drafts = [
      ...Array.from({ length: 24 }, () => photo("draft", null)),
      photo("draft", null),
    ];
    expect(countUnitContent(drafts)).toEqual({ todo: 0, needs_photo: 25, approved: 0, all: 25 });
    const cutout = { status: "draft", image_url: null, image_status: "needs_cutout" };
    expect(matchesUnitContentFilter(cutout, "todo")).toBe(false);
    expect(matchesUnitContentFilter(cutout, "needs_photo")).toBe(true);
    expect(matchesUnitContentFilter({ ...cutout, image_url: "https://cdn.example/cutout.png" }, "todo")).toBe(true);
    expect(matchesUnitContentFilter({ status: "draft", image_url: null }, "todo")).toBe(false);
    expect(matchesUnitContentFilter({ status: "approved", image_url: null }, "needs_photo")).toBe(false);
    expect(matchesUnitContentFilter({ status: "approved", image_url: null }, "approved")).toBe(true);
  });

  it("opens a deep link on the tab that actually lists that row", () => {
    expect(unitContentTabForRow(photo("approved", null))).toBe("all");
    expect(unitContentTabForRow(photo("draft", "https://cdn.example/a.png"))).toBe("todo");
    expect(unitContentTabForRow(photo("draft", null))).toBe("needs_photo");
    expect(unitContentTabForRow(photo("failed", "https://cdn.example/b.png"))).toBe("todo");
  });

  it("has a friendly empty line for every tab", () => {
    for (const filter of UNIT_CONTENT_FILTERS) {
      const message = unitContentEmptyMessage(filter);
      expect(message.length).toBeGreaterThan(12);
      expect(message).not.toMatch(/nothing here/i);
    }
    expect(unitContentEmptyMessage("todo")).toMatch(/Needs a photo/);
    expect(unitContentEmptyMessage("needs_photo")).toMatch(/photo/);
  });

  it("is the only predicate the Unit content page uses for the badge and the list", () => {
    const page = readFileSync("src/pages/admin/AdminUnitContentPage.tsx", "utf8");
    expect(page).toContain("countUnitContent(rows)");
    expect(page).toContain("filterUnitContent(rows, filter)");
    expect(page).toContain("unitContentEmptyMessage(filter)");
    expect(page).toContain('label: "Needs a photo"');
    expect(page).toContain("Cut-out PNG");
    expect(page).not.toContain('rows.filter((r) => r.status !== "approved")');
    expect(page).not.toContain("Nothing here.");
  });
});
