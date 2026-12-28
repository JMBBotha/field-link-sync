import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatDistanceFromBottom, nextChatStick, orbParallax, shouldStickChatToBottom } from "@/lib/mandy/chatScroll";

describe("Mandy chat auto-scroll and orb parallax", () => {
  it("sticks to the bottom until the user scrolls up, then resumes on a new turn", () => {
    expect(chatDistanceFromBottom({ scrollHeight: 1000, scrollTop: 900, clientHeight: 100 })).toBe(0);
    expect(shouldStickChatToBottom(40)).toBe(true);
    expect(shouldStickChatToBottom(200)).toBe(false);
    expect(nextChatStick({ stick: true, distance: 240, userScroll: true, newTurn: false })).toBe(false);
    expect(nextChatStick({ stick: false, distance: 20, userScroll: true, newTurn: false })).toBe(true);
    expect(nextChatStick({ stick: false, distance: 240, userScroll: false, newTurn: true })).toBe(true);
  });

  it("scales the orb down as the chat scrolls and freezes that motion when reduced", () => {
    expect(orbParallax(0, false).scale).toBe(1);
    expect(orbParallax(240, false).scale).toBeLessThan(0.85);
    expect(orbParallax(240, true)).toEqual({ scale: 1, shift: 0, fade: 0.72 });
  });

  it("keeps the chat orb sticky with a fade and honours reduced motion", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const ui = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(css).toContain('.mandy-sheet[data-chat="true"] .mandy-dial-stage');
    expect(css).toContain("position: sticky");
    expect(css).toContain("--mandy-orb-scale");
    expect(css).toContain("linear-gradient");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-dial-stage \.mandy-dial/);
    expect(ui).toContain("scrollChatToBottom");
    expect(ui).toContain("onBodyScroll");
    expect(ui).toContain("orbParallax");
  });
});
