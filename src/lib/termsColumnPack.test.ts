import { describe, expect, it } from "vitest";
import { packTermsColumns } from "./termsColumnPack";

describe("packTermsColumns", () => {
  it("fills the left column before the right, and does not leave a full column empty", () => {
    const heights = Array.from({ length: 20 }, () => 10);
    const pages = packTermsColumns(heights, 100, 100);
    expect(pages.length).toBe(1);
    expect(pages[0].left).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(pages[0].right).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(pages[0].breakBefore).toBe(false);
  });

  it("starts a new page once both columns are full, and only the last column may end early", () => {
    const heights = Array.from({ length: 25 }, () => 10);
    const pages = packTermsColumns(heights, 100, 100);
    expect(pages).toHaveLength(2);
    expect(pages[0].left).toHaveLength(10);
    expect(pages[0].right).toHaveLength(10);
    expect(pages[1].breakBefore).toBe(true);
    // The last page is balanced across both columns so the sign-off still fits under it.
    expect(pages[1].left).toEqual([20, 21, 22]);
    expect(pages[1].right).toEqual([23, 24]);
    for (const page of pages.slice(0, -1)) {
      const left = page.left.reduce((s, i) => s + heights[i], 0);
      const right = page.right.reduce((s, i) => s + heights[i], 0);
      expect(100 - left).toBeLessThan(10);
      expect(100 - right).toBeLessThan(10);
    }
  });

  it("uses the shorter first page, then full pages", () => {
    const heights = Array.from({ length: 10 }, () => 20);
    const pages = packTermsColumns(heights, 40, 100);
    expect(pages[0].breakBefore).toBe(false);
    expect(pages[0].left).toEqual([0, 1]);
    expect(pages[0].right).toEqual([2, 3]);
    expect(pages[1].left.length).toBe(3);
    expect(pages[1].right.length).toBe(3);
  });

  it("balances a short tail so neither column runs the full page", () => {
    const heights = [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50];
    const pages = packTermsColumns(heights, 250, 250);
    expect(pages).toHaveLength(2);
    const last = pages[1];
    const h = (idx: number[]) => idx.reduce((s, i) => s + heights[i], 0);
    expect(Math.abs(h(last.left) - h(last.right))).toBeLessThanOrEqual(50);
  });

  it("keeps room for the closing sign-off on the last page, and never makes a page that is only that block", () => {
    const heights = Array.from({ length: 12 }, () => 50);
    // 12 sections balance to 300 per column on a 300 page: no room for a 60 sign-off, so one page is
    // filled and the rest carries over to a last page that has room.
    const tight = packTermsColumns(heights, 300, 300, 60);
    expect(tight.length).toBe(2);
    const lastTallest = Math.max(...[tight[1].left, tight[1].right].map((c) => c.reduce((s, i) => s + heights[i], 0)));
    expect(lastTallest).toBeLessThanOrEqual(300 - 60);
    // Same sections, no reserve: one page holds them.
    expect(packTermsColumns(heights, 300, 300, 0)).toHaveLength(1);
  });

  it("every section is placed exactly once, in order", () => {
    const heights = [30, 80, 20, 60, 90, 40, 70, 10, 55, 65, 35];
    const pages = packTermsColumns(heights, 120, 200, 40);
    expect(pages.flatMap((p) => [...p.left, ...p.right])).toEqual(heights.map((_, i) => i));
    expect(pages[0].breakBefore).toBe(false);
  });

  it("does not start a new page for the sign-off when the last page already has room", () => {
    // 8 x 50 balances to 200 per column; 300 page with 60 reserve still has 40 to spare.
    const heights = Array.from({ length: 8 }, () => 50);
    const pages = packTermsColumns(heights, 300, 300, 60);
    expect(pages).toHaveLength(1);
    const h = (idx: number[]) => idx.reduce((s, i) => s + heights[i], 0);
    expect(Math.max(h(pages[0].left), h(pages[0].right))).toBeLessThanOrEqual(240);
  });
});
