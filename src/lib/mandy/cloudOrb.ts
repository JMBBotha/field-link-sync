/**
 * Mandy's blue cloud orb: particle counts, device caps, and motion.
 * The WebGL view reads these; tests cover them without a GPU.
 */
import type { MandyDialMood } from "./overlayStatus";

export type CloudMood = MandyDialMood | "designer";

export type CloudDevice = {
  mobile: boolean;
  lowEnd: boolean;
  reducedMotion: boolean;
};

/** Launcher breathe: one scale and glow cycle, in seconds. */
export const FAB_BREATHE_SECONDS = 3.5;

/** Previous dial counts, before the denser dust pass. */
export const CLOUD_COUNT_BEFORE = { desktop: 3800, mobile: 1600, miniDesktop: 420, miniMobile: 320 };

export function cloudParticleCount(input: { mobile: boolean; reducedMotion: boolean; lowEnd?: boolean; mini?: boolean }): number {
  const mini = Boolean(input.mini);
  if (input.reducedMotion) {
    if (mini) return input.lowEnd || input.mobile ? 280 : 420;
    return input.lowEnd ? 1200 : input.mobile ? 1800 : 2800;
  }
  if (mini) {
    if (input.lowEnd) return 3200;
    return input.mobile ? 5600 : 8200;
  }
  if (input.lowEnd) return 10000;
  return input.mobile ? 15000 : 20000;
}

export function cloudMiniParticleCount(input: { mobile: boolean; reducedMotion: boolean; lowEnd?: boolean }): number {
  return cloudParticleCount({
    mobile: input.mobile,
    lowEnd: Boolean(input.lowEnd),
    reducedMotion: input.reducedMotion,
    mini: true,
  });
}

export function cloudDprCap(input: { mobile: boolean; lowEnd: boolean }): number {
  if (input.lowEnd) return 1;
  if (input.mobile) return 1.25;
  return 1.5;
}

export function cloudBreathRate(mini: boolean, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return mini ? (Math.PI * 2) / FAB_BREATHE_SECONDS : 0.72;
}

export function cloudMotion(mood: CloudMood, level: number, reducedMotion: boolean, mini = false): {
  speed: number;
  brightness: number;
  tightness: number;
  breathe: number;
} {
  const drive = Math.max(0, Math.min(1, level));
  if (reducedMotion) return { speed: 0.03, brightness: 0.62, tightness: 1, breathe: 0.01 };
  if (mini) return { speed: 0.34, brightness: 1.12, tightness: 1, breathe: 0.045 };
  if (mood === "listening") return { speed: 0.30, brightness: 1.14 + drive * 0.14, tightness: 0.96, breathe: 0.024 + drive * 0.02 };
  if (mood === "speaking") return { speed: 0.26 + drive * 0.16, brightness: 1.10 + drive * 0.16, tightness: 0.98, breathe: 0.022 + drive * 0.02 };
  if (mood === "thinking" || mood === "designer") return { speed: 0.14, brightness: 0.68, tightness: 1.02, breathe: 0.016 };
  if (mood === "muted") return { speed: 0.12, brightness: 0.54, tightness: 1, breathe: 0.012 };
  return { speed: 0.22, brightness: 1.06, tightness: 1, breathe: 0.026 };
}

let webglProbe: boolean | null = null;

export function webglAvailable(): boolean {
  if (webglProbe != null) return webglProbe;
  try {
    if (typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    if (typeof canvas.getContext !== "function") return false;
    const proto = typeof HTMLCanvasElement !== "undefined" ? HTMLCanvasElement.prototype.getContext : null;
    if (typeof proto === "function" && /not implemented/i.test(Function.prototype.toString.call(proto))) {
      webglProbe = false;
      return false;
    }
    try {
      const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      webglProbe = Boolean(gl);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      return webglProbe;
    } catch {
      webglProbe = false;
      return false;
    }
  } catch {
    webglProbe = false;
    return false;
  }
}

export function isMobileOrb(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 820px), (pointer: coarse)").matches;
}

export function isLowEndOrb(): boolean {
  if (typeof navigator === "undefined") return false;
  const cores = navigator.hardwareConcurrency || 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return cores <= 4 || (typeof memory === "number" && memory <= 4);
}

export function cloudDevice(): CloudDevice {
  const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return { mobile: isMobileOrb(), lowEnd: isLowEndOrb(), reducedMotion };
}
