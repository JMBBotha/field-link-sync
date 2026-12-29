import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FAB_BREATHE_SECONDS, cloudBreathRate, cloudMiniParticleCount, cloudMotion, cloudParticleCount } from "@/lib/mandy/cloudOrb";

describe("Mandy pink cloud orb", () => {
  it("uses fewer particles on mobile and when motion is reduced", () => {
    expect(cloudParticleCount({ mobile: false, reducedMotion: false })).toBeGreaterThan(3000);
    expect(cloudParticleCount({ mobile: true, reducedMotion: false })).toBeLessThan(cloudParticleCount({ mobile: false, reducedMotion: false }));
    expect(cloudParticleCount({ mobile: true, reducedMotion: true })).toBeLessThan(cloudParticleCount({ mobile: true, reducedMotion: false }));
  });

  it("slows and dims while thinking, and follows level while listening and speaking", () => {
    const idle = cloudMotion("ready", 0, false);
    const listen = cloudMotion("listening", 0.8, false);
    const speak = cloudMotion("speaking", 0.8, false);
    const think = cloudMotion("thinking", 0, false);
    const designer = cloudMotion("designer", 0, false);
    expect(listen.brightness).toBeGreaterThan(idle.brightness);
    expect(listen.tightness).toBeLessThan(idle.tightness);
    expect(speak.speed).toBeGreaterThan(cloudMotion("speaking", 0.1, false).speed);
    expect(think.speed).toBeLessThan(idle.speed);
    expect(designer.brightness).toBeLessThan(idle.brightness);
    expect(cloudMotion("ready", 0, true).speed).toBeLessThan(idle.speed);
  });

  it("keeps the launcher cloud swirling, with a 3.5s breathe and a still reduced-motion fallback", () => {
    expect(FAB_BREATHE_SECONDS).toBeGreaterThanOrEqual(3);
    expect(FAB_BREATHE_SECONDS).toBeLessThanOrEqual(4);
    expect(cloudMiniParticleCount({ mobile: true, reducedMotion: false })).toBeLessThan(cloudParticleCount({ mobile: true, reducedMotion: false }));
    expect(cloudMiniParticleCount({ mobile: true, reducedMotion: true })).toBeLessThan(cloudMiniParticleCount({ mobile: true, reducedMotion: false }));
    expect(cloudMotion("ready", 0, false, true).speed).toBeGreaterThan(cloudMotion("ready", 0, false).speed);
    expect(cloudBreathRate(true, false)).toBeCloseTo((Math.PI * 2) / FAB_BREATHE_SECONDS);
    expect(cloudBreathRate(true, true)).toBe(0);
    expect(cloudMotion("ready", 0, true, true).breathe).toBeLessThan(0.02);
  });

  it("keeps the old orb as the WebGL fallback and leaves the dial size alone", () => {
    const dial = readFileSync("src/components/mandy/MandyDial.tsx", "utf8");
    const css = readFileSync("src/components/mandy/mandyOverlay.css", "utf8");
    expect(dial).toContain("MandyCloudOrb");
    expect(dial).toContain("mandy-dial-orb");
    expect(dial).toContain("webglAvailable");
    expect(css).toContain("width: 176px");
    expect(css).toContain(".mandy-dial.is-cloud .mandy-dial-orb");
    const cloud = readFileSync("src/components/mandy/MandyCloudOrb.tsx", "utf8");
    expect(cloud).toContain("vec3 cyan");
    expect(cloud).toContain("vec3 navy");
    expect(cloud).toContain("vec3 heart");
    expect(cloud).not.toContain("vec3 hot");
    const fab = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(fab).toContain("MandyCloudOrb");
    expect(cloud).toContain("mandy-fab-cloud");
    expect(fab).toContain('aria-label={badge ? "Ask Mandy, design ready" : "Ask Mandy"}');
    expect(css).toContain(".mandy-fab.is-cloud .mandy-fab-orb");
    expect(css).toContain("mandy-fab-live 3.5s");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-fab\.is-cloud \.mandy-fab-orb/);
    expect(cloud).toContain("startMini2d");
  });
});
