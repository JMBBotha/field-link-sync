import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CLOUD_COUNT_BEFORE, FAB_BREATHE_SECONDS, cloudBreathRate, cloudDprCap, cloudMiniParticleCount, cloudMotion, cloudParticleCount } from "@/lib/mandy/cloudOrb";

describe("Mandy pink cloud orb", () => {
  it("uses fewer particles on mobile and when motion is reduced", () => {
    expect(cloudParticleCount({ mobile: false, reducedMotion: false })).toBeGreaterThanOrEqual(CLOUD_COUNT_BEFORE.desktop * 3);
    expect(cloudParticleCount({ mobile: true, reducedMotion: false })).toBeGreaterThanOrEqual(CLOUD_COUNT_BEFORE.mobile * 3);
    expect(cloudParticleCount({ mobile: true, reducedMotion: false })).toBeLessThan(cloudParticleCount({ mobile: false, reducedMotion: false }));
    expect(cloudParticleCount({ mobile: false, lowEnd: true, reducedMotion: false })).toBeLessThan(cloudParticleCount({ mobile: false, reducedMotion: false }));
    expect(cloudParticleCount({ mobile: true, reducedMotion: true })).toBeLessThan(cloudParticleCount({ mobile: true, reducedMotion: false }));
    expect(cloudMiniParticleCount({ mobile: false, reducedMotion: false })).toBeGreaterThanOrEqual(CLOUD_COUNT_BEFORE.miniDesktop * 3);
    expect(cloudMiniParticleCount({ mobile: true, reducedMotion: false })).toBeGreaterThanOrEqual(CLOUD_COUNT_BEFORE.miniMobile * 3);
    expect(cloudDprCap({ mobile: false, lowEnd: false })).toBeLessThanOrEqual(1.5);
    expect(cloudDprCap({ mobile: true, lowEnd: false })).toBeLessThan(cloudDprCap({ mobile: false, lowEnd: false }));
    expect(cloudDprCap({ mobile: true, lowEnd: true })).toBe(1);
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
    expect(cloud).toContain("vec3 royal");
    expect(cloud).toContain("vec3 electric");
    expect(cloud).toContain("vec3 azure");
    expect(cloud).not.toContain("vec3 heart");
    expect(cloud).not.toContain("vec3 hot");
    const fab = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(fab).toContain("MandyCloudOrb");
    expect(cloud).toContain("mandy-fab-cloud");
    expect(fab).toContain('aria-label={badge ? "Ask Mandy, design ready" : "Ask Mandy"}');
    expect(css).toContain(".mandy-fab.is-cloud .mandy-fab-orb");
    expect(css).toContain("mandy-fab-live 3.5s");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*mandy-fab\.is-cloud \.mandy-fab-orb/);
    expect(cloud).toContain("startMini2d");
    expect(cloud).toContain("mix(0.78, 0.98, fract(aSeed * 7.13))");
    expect(cloud).toContain("HAZE_FRAG");
    expect(cloud).toContain("vec3(0.110, 0.271, 0.588)");
    expect(cloud).toContain("vec3(0.165, 0.365, 0.722)");
    expect(cloud).toContain("blendFuncSeparate");
    expect(cloud).toContain("lumpNoise");
    expect(cloud).toContain("wobble");
    expect(cloud).toContain("spill");
    expect(cloud).toContain("mix(0.64, 0.80, limbHaze)");
    expect(cloud).toContain("mix(0.074, 0.042, 1.0 - shell)");
    expect(cloud).toContain("float fresnel");
    expect(cloud).toContain("mix(0.980, 0.946, max(vLimb, outerBand * 0.85))");
    expect(cloud).toContain("0.82 + Math.pow(Math.random(), 0.55) * 0.20");
    expect(cloud).toContain("float outerBand");
    expect(cloud).toContain("vSpeck * 0.64");
    expect(cloudParticleCount({ mobile: false, reducedMotion: false })).toBeGreaterThanOrEqual(22000);
    expect(cloudParticleCount({ mobile: true, reducedMotion: false })).toBeGreaterThanOrEqual(16000);
    expect(cloud).toContain("precision highp float");
    expect(cloud).toContain("uYawC");
    expect(cloud).toContain("uBreath");
    expect(cloud).toContain("curl(");
    expect(cloud).toContain("aLayer");
    expect(cloud).toContain("gl.drawArrays(gl.POINTS");
    expect(cloud).toContain("IntersectionObserver");
    expect(cloud).toContain("visibilitychange");
    expect(cloud).toContain("launcherContext");
    expect(cloud).toContain("cloudDprCap");
    expect(css).toContain(".mandy-dial.is-cloud .mandy-dial-orb-wrap");
    expect(css).toMatch(/\.mandy-overlay \{[\s\S]*background: rgba\(16, 20, 28, 0\.62\);/);
    expect(css).not.toMatch(/\.mandy-overlay \{[\s\S]*backdrop-filter: blur\(10px\)/);
    expect(css).toContain(".mandy-fab.is-cloud");
    expect(css).toMatch(/\.mandy-fab\.is-cloud \{[\s\S]*backdrop-filter: none/);
  });
});
