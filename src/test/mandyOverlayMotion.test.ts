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

  it("hugs the orb with a closer halo and a clipped aurora behind it", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const dial = readFileSync("src/components/mandy/MandyDial.tsx", "utf8");
    expect(dial).toContain("mandy-dial-aurora");
    expect(dial).toContain('r="78"');
    expect(dial).toContain("i % 6 === 0 ? 66 : 70");
    expect(css).toContain(".mandy-dial-aurora");
    expect(css).toContain("@keyframes mandy-aurora");
    expect(css).toContain("overflow: hidden");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-dial-aurora/);
  });

  it("makes the orb liquid and lets the halo breathe with it", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const dial = readFileSync("src/components/mandy/MandyDial.tsx", "utf8");
    expect(dial).toContain("mandy-dial-halo");
    expect(dial).toContain("mandy-dial-orb-shine");
    expect(dial).toContain("mandy-dial-orb-caustic");
    expect(css).toContain("@keyframes mandy-liquid");
    expect(css).toContain("@keyframes mandy-halo-breathe");
    expect(css).toContain("@keyframes mandy-halo-breathe-live");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-dial-halo/);
  });

  it("changes orb, aurora, and halo mood for ready, listening, thinking, speaking, and muted", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const dial = readFileSync("src/components/mandy/MandyDial.tsx", "utf8");
    expect(dial).toContain("data-mood={mood}");
    expect(css).toContain('.mandy-dial[data-mood="listening"]');
    expect(css).toContain('.mandy-dial[data-mood="thinking"]');
    expect(css).toContain('.mandy-dial[data-mood="speaking"]');
    expect(css).toContain('.mandy-dial[data-mood="muted"]');
    expect(css).toContain("@keyframes mandy-aurora-swirl");
    expect(css).toContain("transition: opacity 0.5s ease");
  });

  it("keeps READY breathing slow and calm", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    expect(css).toContain('.mandy-dial[data-mood="ready"] .mandy-dial-orb-wrap { animation-duration: 9s; }');
    expect(css).toContain('.mandy-dial[data-mood="ready"] .mandy-dial-halo { animation-duration: 9s; }');
    expect(css).toContain("scale(1.028)");
  });

  it("gives the chat dial room so the halo is not clipped, and keeps the FAB a translucent mini orb", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const ui = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(css).toContain(".mandy-dial-stage");
    expect(css).toContain("padding: 18px 16px 28px");
    expect(css).toContain(".mandy-fab-orb");
    expect(css).toContain("backdrop-filter: blur(16px)");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-fab-orb/);
    expect(ui).toContain("mandy-fab-orb");
    expect(ui).not.toContain("mandy-dial-ring");
  });
});
