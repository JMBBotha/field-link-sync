import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Mandy overlay iPhone safe areas", () => {
  it("keeps the header, toast, close control, and input bar clear of the status bar and home indicator", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const ui = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(css).toContain("padding: calc(12px + var(--mandy-safe-top, env(safe-area-inset-top, 0px))) 16px 8px");
    expect(css).toContain("top: calc(64px + var(--mandy-safe-top, env(safe-area-inset-top, 0px)))");
    expect(css).toContain("top: calc(108px + var(--mandy-safe-top, env(safe-area-inset-top, 0px)))");
    expect(css).toContain("margin: 8px 12px calc(12px + var(--mandy-safe-bottom, env(safe-area-inset-bottom, 0px)))");
    expect(css).toContain("padding-bottom: var(--mandy-safe-bottom, env(safe-area-inset-bottom, 0px))");
    expect(css).toContain("env(safe-area-inset-top, 0px)");
    expect(css).toContain("env(safe-area-inset-bottom, 0px)");
    expect(ui).toContain('aria-label="Close Mandy"');
    expect(ui).toContain('data-testid="mandy-close"');
    expect(ui).toContain("mandy-close-btn");
    expect(ui).toContain("strokeWidth={2.85}");
    expect(css).toContain(".mandy-close-btn");
    expect(css).toContain("#fb923c");
    expect(css).toContain("stroke-width: 2.85");
  });
});
