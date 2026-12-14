import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /.(tsx?|css)$/.test(p) ? [p] : []; });

describe("Classic layout removed (Johan 14 Dec 2026)", () => {
  it("classic components and the layout preference hook are gone", () => {
    expect(existsSync("src/components/classic")).toBe(false);
    expect(existsSync("src/hooks/useLayoutVersion.ts")).toBe(false);
  });
  it("nothing reads the saved fl_layout_version choice, so a stored classic choice cannot bring the old view back", () => {
    const hits = walk("src").filter((f) => !f.startsWith("src/test/")).filter((f) => /fl_layout_version|useLayoutVersion|LayoutToggleButton|components\/classic/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("the dispatch calendar's own Board / classic view choice (fls.calendar.v8view) is untouched", () => {
    expect(readFileSync("src/pages/admin/AdminDispatchPage.tsx", "utf8")).toContain("fls.calendar.v8view");
  });
});
