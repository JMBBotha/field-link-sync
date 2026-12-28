import type { MandyPhase } from "@/lib/mandy/realtimeTurn";

export type MandyOverlayStatus = "READY" | "LISTENING" | "THINKING" | "SPEAKING" | "MUTED" | "DONE" | "DISCONNECTED";

/** Short overlay pill. Phase labels in mandyStatusLabel stay the spoken/status-line copy. */
export function mandyOverlayStatus(
  phase: MandyPhase,
  input?: { toast?: string | null; completed?: boolean; micMuted?: boolean; live?: boolean },
): MandyOverlayStatus {
  if (phase === "disconnected") return "DISCONNECTED";
  if (input?.micMuted && phase !== "thinking" && phase !== "working" && phase !== "hearing" && phase !== "starting") return "MUTED";
  if (phase === "listening" && input?.live !== false) return "LISTENING";
  if (phase === "listening") return "READY";
  if (phase === "speaking" || phase === "greeting") return "SPEAKING";
  if (phase === "thinking" || phase === "working" || phase === "hearing" || phase === "starting") return "THINKING";
  if (input?.toast || input?.completed) return "DONE";
  return "READY";
}

/** Live caption for the input well: typed text wins, otherwise the words she is hearing. */
export function liveInputValue(typed: string, heard: string, listening: boolean): string {
  if (typed) return typed;
  if (listening && heard.trim()) return heard;
  return typed;
}

/** Stop is only useful while Mandy is actually listening, thinking, or speaking. */
export function mandyStopActive(phase: MandyPhase, input?: { heard?: string; live?: boolean }): boolean {
  if (phase === "listening" || phase === "hearing" || phase === "thinking" || phase === "working" || phase === "speaking" || phase === "greeting" || phase === "starting") {
    return input?.live !== false || phase !== "listening";
  }
  return Boolean(input?.heard?.trim()) && phase !== "idle" && phase !== "disconnected";
}

export type MandyDialMood = "ready" | "listening" | "thinking" | "speaking" | "muted";

/** Dial mood follows the same pill states, so the orb, aurora, and halo change with her. */
export function mandyDialMood(phase: MandyPhase, input?: { micMuted?: boolean; live?: boolean }): MandyDialMood {
  if (input?.micMuted && phase !== "thinking" && phase !== "working" && phase !== "hearing" && phase !== "starting" && phase !== "speaking" && phase !== "greeting") {
    return "muted";
  }
  if (phase === "listening" && input?.live !== false) return "listening";
  if (phase === "speaking" || phase === "greeting") return "speaking";
  if (phase === "thinking" || phase === "working" || phase === "hearing" || phase === "starting") return "thinking";
  return "ready";
}
