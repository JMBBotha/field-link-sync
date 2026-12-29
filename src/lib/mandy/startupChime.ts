/**
 * One warm airy pad swell when Mandy opens. Generated in the browser so there
 * is no extra audio file. Peak is about 0.2, around -14 dBFS.
 */
import { shouldGreetOnOpen } from "./openGreeting";

export const STARTUP_CHIME_SECONDS = 1.8;
/** About -14 dBFS. */
export const STARTUP_CHIME_PEAK = 0.2;
/**
 * Peak of the un-normalised C-major pad at 48 kHz, computed once so the
 * swell is deterministic. Eight detuned sines, envelope sin(pi t/D)^2.
 */
export const STARTUP_CHIME_RAW_PEAK = 7.165826167673375;
const PAD_FREQS = [261.63, 329.63, 392.0, 523.25];

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function shouldPlayStartupChime(opts: {
  muted: boolean;
  userId?: string | null;
  now?: number;
  reducedMotion?: boolean;
}): boolean {
  if (opts.muted) return false;
  if (opts.reducedMotion ?? prefersReducedMotion()) return false;
  if (opts.userId && !shouldGreetOnOpen(opts.userId, opts.now ?? Date.now())) return false;
  return true;
}

/** C-major pad: each note is two sines detuned by ±0.6 Hz, slow swell in and out. */
export function startupChimeSamples(sampleRate: number): Float32Array {
  const duration = STARTUP_CHIME_SECONDS;
  const n = Math.max(1, Math.round(duration * sampleRate));
  const out = new Float32Array(n);
  const scale = STARTUP_CHIME_PEAK / STARTUP_CHIME_RAW_PEAK;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.sin(Math.PI * t / duration) ** 2;
    let sum = 0;
    for (const freq of PAD_FREQS) {
      sum += Math.sin(2 * Math.PI * (freq - 0.6) * t);
      sum += Math.sin(2 * Math.PI * (freq + 0.6) * t);
    }
    out[i] = sum * env * scale;
  }
  return out;
}

export function chimePeak(samples: Float32Array): number {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  return peak;
}

export async function playStartupChime(ctx: AudioContext | null): Promise<void> {
  if (!ctx) return;
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const samples = startupChimeSamples(ctx.sampleRate || 48000);
  const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate || 48000);
  buffer.getChannelData(0).set(samples);
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = 1;
  src.buffer = buffer;
  src.connect(gain);
  gain.connect(ctx.destination);
  await new Promise<void>((resolve) => {
    src.onended = () => resolve();
    try { src.start(); } catch { resolve(); }
    window.setTimeout(resolve, Math.round(STARTUP_CHIME_SECONDS * 1000) + 80);
  });
}
