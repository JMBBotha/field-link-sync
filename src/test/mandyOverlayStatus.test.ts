import { describe, expect, it } from "vitest";
import { mandyDialMood, mandyOverlayStatus } from "@/lib/mandy/overlayStatus";

describe("mandy overlay status pill", () => {
  it("maps live overlay phases to the short pill labels", () => {
    expect(mandyOverlayStatus("idle")).toBe("READY");
    expect(mandyOverlayStatus("listening")).toBe("LISTENING");
    expect(mandyOverlayStatus("hearing")).toBe("THINKING");
    expect(mandyOverlayStatus("thinking")).toBe("THINKING");
    expect(mandyOverlayStatus("working")).toBe("THINKING");
    expect(mandyOverlayStatus("starting")).toBe("THINKING");
    expect(mandyOverlayStatus("speaking")).toBe("SPEAKING");
    expect(mandyOverlayStatus("greeting")).toBe("SPEAKING");
    expect(mandyOverlayStatus("disconnected")).toBe("DISCONNECTED");
  });

  it("shows DONE after a completed overlay action", () => {
    expect(mandyOverlayStatus("idle", { toast: "Quote archived" })).toBe("DONE");
    expect(mandyOverlayStatus("idle", { completed: true })).toBe("DONE");
    expect(mandyOverlayStatus("listening", { completed: true })).toBe("LISTENING");
  });

  it("shows MUTED when the mic is off, and never claims LISTENING unless the session is live", () => {
    expect(mandyOverlayStatus("listening", { micMuted: true, live: true })).toBe("MUTED");
    expect(mandyOverlayStatus("idle", { micMuted: true })).toBe("MUTED");
    expect(mandyOverlayStatus("listening", { live: false })).toBe("READY");
    expect(mandyOverlayStatus("thinking", { micMuted: true })).toBe("THINKING");
  });

  it("gives the dial a distinct mood for ready, listening, thinking, speaking, and muted", () => {
    expect(mandyDialMood("idle")).toBe("ready");
    expect(mandyDialMood("listening", { live: true })).toBe("listening");
    expect(mandyDialMood("thinking")).toBe("thinking");
    expect(mandyDialMood("speaking")).toBe("speaking");
    expect(mandyDialMood("listening", { micMuted: true, live: true })).toBe("muted");
    expect(mandyDialMood("thinking", { micMuted: true })).toBe("thinking");
  });
});
