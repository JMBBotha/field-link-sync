/**
 * Mandy's blue cloud orb: particle counts and motion for each state.
 * The WebGL view reads these; tests cover them without a GPU.
 */
import type { MandyDialMood } from "./overlayStatus";

export type CloudMood = MandyDialMood | "designer";

/** Launcher breathe: one scale and glow cycle, in seconds. */
export const FAB_BREATHE_SECONDS = 3.5;

export function cloudParticleCount(input: { mobile: boolean; reducedMotion: boolean }): number {
  if (input.reducedMotion) return input.mobile ? 480 : 800;
  return input.mobile ? 1600 : 3800;
}

export function cloudMiniParticleCount(input: { mobile: boolean; reducedMotion: boolean }): number {
  if (input.reducedMotion) return 120;
  return input.mobile ? 320 : 420;
}

export function cloudBreathRate(mini: boolean, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return mini ? (Math.PI * 2) / FAB_BREATHE_SECONDS : 1.15;
}

export function cloudMotion(mood: CloudMood, level: number, reducedMotion: boolean, mini = false): {
  speed: number;
  brightness: number;
  tightness: number;
  breathe: number;
} {
  const drive = Math.max(0, Math.min(1, level));
  if (reducedMotion) return { speed: 0.04, brightness: 0.62, tightness: 1, breathe: 0.01 };
  if (mini) return { speed: 0.72, brightness: 0.86, tightness: 1, breathe: 0.07 };
  if (mood === "listening") return { speed: 0.62, brightness: 0.92 + drive * 0.35, tightness: 0.86, breathe: 0.03 + drive * 0.04 };
  if (mood === "speaking") return { speed: 0.48 + drive * 0.9, brightness: 0.8 + drive * 0.55, tightness: 0.94, breathe: 0.025 + drive * 0.05 };
  if (mood === "thinking" || mood === "designer") return { speed: 0.2, brightness: 0.48, tightness: 1.04, breathe: 0.018 };
  if (mood === "muted") return { speed: 0.16, brightness: 0.4, tightness: 1, breathe: 0.012 };
  return { speed: 0.34, brightness: 0.74, tightness: 1, breathe: 0.035 };
}

export function webglAvailable(): boolean {
  try {
    if (typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    if (typeof canvas.getContext !== "function") return false;
    const proto = typeof HTMLCanvasElement !== "undefined" ? HTMLCanvasElement.prototype.getContext : null;
    if (typeof proto === "function" && /not implemented/i.test(Function.prototype.toString.call(proto))) return false;
    try {
      return Boolean(canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

export function isMobileOrb(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 820px), (pointer: coarse)").matches;
}
