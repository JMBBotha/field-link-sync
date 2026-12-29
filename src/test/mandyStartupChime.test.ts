import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { greetingForOpen } from "@/lib/mandy/openGreeting";
import {
  STARTUP_CHIME_PEAK,
  STARTUP_CHIME_SECONDS,
  chimePeak,
  shouldPlayStartupChime,
  startupChimeSamples,
} from "@/lib/mandy/startupChime";

describe("Mandy startup chime", () => {
  beforeEach(() => localStorage.clear());

  it("is a 1.8 s pad swell that starts and ends near zero, peaking near 0.2", () => {
    expect(STARTUP_CHIME_SECONDS).toBe(1.8);
    const samples = startupChimeSamples(48000);
    expect(samples.length).toBe(Math.round(STARTUP_CHIME_SECONDS * 48000));
    expect(chimePeak(samples)).toBeGreaterThan(0.19);
    expect(chimePeak(samples)).toBeLessThanOrEqual(STARTUP_CHIME_PEAK + 0.002);
    expect(Math.abs(samples[0])).toBeLessThan(0.001);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.001);
  });

  it("stays quiet when muted, for reduced motion, or on a quick reopen", () => {
    expect(shouldPlayStartupChime({ muted: true, reducedMotion: false })).toBe(false);
    expect(shouldPlayStartupChime({ muted: false, reducedMotion: true })).toBe(false);
    greetingForOpen({ userId: "u1", name: "Johan", now: new Date("2026-12-29T08:00:00Z"), rand: () => 0 });
    expect(shouldPlayStartupChime({ muted: false, reducedMotion: false, userId: "u1", now: Date.parse("2026-12-29T08:00:20Z") })).toBe(false);
    expect(shouldPlayStartupChime({ muted: false, reducedMotion: false, userId: "u1", now: Date.parse("2026-12-29T08:02:00Z") })).toBe(true);
  });

  it("no longer plays the 880 Hz ready beep, and mutes the unlock clip", () => {
    const dock = readFileSync("src/components/mandy/MandyDock.tsx", "utf8");
    const unlock = readFileSync("src/lib/mandy/voiceUnlock.ts", "utf8");
    expect(dock).not.toContain("playReadyBeep");
    expect(dock).not.toContain("880");
    expect(dock).toContain("playStartupChime");
    expect(unlock).toContain("el.muted = true");
    expect(unlock).toContain("el.volume = 0");
  });
});
