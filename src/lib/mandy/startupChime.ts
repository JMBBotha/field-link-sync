/**
 * One soft startup chime when Mandy opens. Generated in the browser so there
 * is no extra audio file. Peak is about -18 dBFS.
 */
import { shouldGreetOnOpen } from "./openGreeting";

export const STARTUP_CHIME_SECONDS = 0.75;
/** 10^(-18/20) ≈ 0.126 */
export const STARTUP_CHIME_PEAK = 0.126;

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

/** Rising two-note swell: G4 into C5, soft attack and fade. */
export function startupChimeSamples(sampleRate: number): Float32Array {
  const n = Math.max(1, Math.round(STARTUP_CHIME_SECONDS * sampleRate));
  const out = new Float32Array(n);
  const low = 392;
  const high = 523.25;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.2);
    const fade = Math.min(1, (STARTUP_CHIME_SECONDS - t) / 0.3);
    const env = Math.max(0, attack * fade);
    const rise = t / STARTUP_CHIME_SECONDS;
    const a = Math.sin(2 * Math.PI * low * t) * (1 - rise * 0.4);
    const b = Math.sin(2 * Math.PI * high * t) * (0.25 + rise * 0.55);
    out[i] = (a + b) * 0.5 * env * STARTUP_CHIME_PEAK;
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
