import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Mandy overlay orb motion", () => {
  it("breathes in READY, glows with a pink undertone, and honours reduced motion", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const dial = readFileSync("src/components/mandy/MandyDial.tsx", "utf8");
    expect(css).toContain("@keyframes mandy-breathe");
    expect(css).toContain(".mandy-dial-orb-wrap");
    expect(css).toContain("rgba(244, 114, 182");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-dial-orb-wrap/);
    expect(dial).toContain("mandy-dial-orb-wrap");
    expect(dial).toContain("data-phase={phase}");
  });
});
