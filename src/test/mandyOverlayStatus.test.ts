import { describe, expect, it } from "vitest";
import { mandyOverlayStatus } from "@/lib/mandy/overlayStatus";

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
});
