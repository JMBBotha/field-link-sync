import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = (rel: string) => readFileSync(resolve(__dirname, "..", rel), "utf8");

describe("radius and shadow tokens", () => {
  const polish = css("styles/uiPolish.css");
  const index = css("index.css");

  it("defines concentric radii: inner = outer − padding", () => {
    expect(polish).toContain("--radius-card: 16px");
    expect(polish).toContain("--radius-card-pad: 8px");
    expect(polish).toContain("--radius-inner: calc(var(--radius-card) - var(--radius-card-pad))");
    expect(polish).toContain("--radius-home-inner: calc(var(--radius-home-card) - var(--radius-home-pad))");
    expect(polish).toContain("--radius-flush: 0px");
    expect(polish).toContain("border-radius: var(--radius-sheet) var(--radius-sheet) 0 0");
  });

  it("defines straight-down elevation shadows with blur = 2 × drop", () => {
    expect(polish).toContain("--shadow-card: 0 4px 8px");
    expect(polish).toContain("--shadow-dropdown: 0 12px 24px");
    expect(polish).toContain("--shadow-modal: 0 24px 48px");
    expect(index).toContain("--shadow-card: 0 4px 8px");
    expect(index).toContain("--shadow-dropdown: 0 12px 24px");
    expect(index).toContain("--shadow-modal: 0 24px 48px");
  });

  it("keeps the three-up mini-tile padding so Needed per day stays on one line", () => {
    const frosted = css("components/dashboard/frosted/frosted.css");
    const dark = css("components/dashboard/frosted/dixiDark.css");
    expect(frosted).toContain(".fd-mini.three .fd-mt { padding: 10px 11px;");
    expect(dark).toContain(".fd-mini.three .fd-mt { padding: 10px 11px; }");
  });

  it("bumps the collapsed rail avatar to 44px", () => {
    const v8 = css("components/v8/v8.css");
    expect(v8).toContain(".v8-richer-halo .v8-rail-avatar");
    expect(v8).toMatch(/\.v8-richer-halo \.v8-rail-avatar \{[^}]*width: 44px; height: 44px;/);
  });
});
