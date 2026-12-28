import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Mandy overlay Review and READY greeting", () => {
  it("keeps Review inside the overlay and auto-speaks after unlock", () => {
    const dock = readFileSync("src/components/mandy/MandyDock.tsx", "utf8");
    expect(dock).toContain("reviewNudgeDetails(nudge)");
    expect(dock).toContain("overlayReadyGreeting");
    expect(dock).toContain("unlockMandyVoiceFromTap(); setOpen(true);");
    expect(dock).not.toContain("if (nudge?.href) go(nudge.href)");
    expect(dock).toContain("onTodayStat");
  });
});
