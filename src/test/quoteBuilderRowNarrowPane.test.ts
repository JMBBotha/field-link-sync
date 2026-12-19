import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Johan 19 Dec 2026: with the split Preview open the Quote Builder pane is ~520-620px wide and the
// line-item Description column collapsed to ~1 character. A container query on the builder pane
// switches the rows to a stacked layout when the pane itself is narrow.
const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");
const doc = readFileSync(resolve(__dirname, "../components/quoting/EstimateDocument.tsx"), "utf8");

describe("Quote Builder line rows in a narrow builder pane", () => {
  it("makes the builder pane a size container (screen only, so print/PDF is unchanged)", () => {
    expect(css).toMatch(/@media screen \{\s*\[data-quote-editor\] \{ container: qb-editor \/ inline-size; \}/);
  });

  it("stacks line rows and hides the column header when the builder pane is <= 720px", () => {
    const start = css.indexOf("@container qb-editor (max-width: 720px)");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("/* Collapsed room sections", start));
    expect(block).toMatch(/\.estimate-lines thead \{ display: none; \}/);
    expect(block).toMatch(/tr\.estimate-line > td:first-child \{ flex: 0 0 100%;/);
    expect(block).toMatch(/\.line-total,[\s\S]*white-space: nowrap;/);
  });

  it("does not override the portrait-phone stacked layout", () => {
    expect(css).toMatch(/@media screen and \(min-width: 640px\), screen and \(orientation: landscape\) \{\s*@container qb-editor/);
  });

  it("keeps the staff cost note on one line", () => {
    expect(doc).toMatch(/line\.staffNote && \(\s*<div data-html2canvas-ignore className="line-cost whitespace-nowrap [^"]*print:hidden/);
  });
});
