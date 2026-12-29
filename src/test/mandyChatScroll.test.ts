import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatDistanceFromBottom, nextChatStick, shouldStickChatToBottom } from "@/lib/mandy/chatScroll";

describe("Mandy chat auto-scroll and docked orb", () => {
  it("sticks to the bottom until the user scrolls up, then resumes on a new turn", () => {
    expect(chatDistanceFromBottom({ scrollHeight: 1000, scrollTop: 900, clientHeight: 100 })).toBe(0);
    expect(shouldStickChatToBottom(40)).toBe(true);
    expect(shouldStickChatToBottom(200)).toBe(false);
    expect(nextChatStick({ stick: true, distance: 240, userScroll: true, newTurn: false })).toBe(false);
    expect(nextChatStick({ stick: false, distance: 20, userScroll: true, newTurn: false })).toBe(true);
    expect(nextChatStick({ stick: false, distance: 240, userScroll: false, newTurn: true })).toBe(true);
  });

  it("docks the chat orb in a reserved strip so messages start below it", () => {
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    const ui = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(css).toContain('.mandy-sheet[data-chat="true"] .mandy-dial-stage');
    expect(css).toContain("height: 88px");
    expect(css).toContain("width: 72px");
    expect(css).toContain("mask-image: linear-gradient");
    expect(css).not.toContain('.mandy-sheet[data-chat="true"] .mandy-dial-stage {\n  position: sticky');
    expect(ui).toContain("scrollChatToBottom");
    expect(ui).toContain("onBodyScroll");
    expect(ui.indexOf("mandy-dial-stage")).toBeLessThan(ui.indexOf('data-testid="mandy-body"'));
    expect(ui).not.toContain("orbParallax");
  });
});
