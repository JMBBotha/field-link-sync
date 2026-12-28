import type { MandyPhase } from "@/lib/mandy/realtimeTurn";

export type MandyOverlayStatus = "READY" | "LISTENING" | "THINKING" | "SPEAKING" | "DONE" | "DISCONNECTED";

/** Short overlay pill. Phase labels in mandyStatusLabel stay the spoken/status-line copy. */
export function mandyOverlayStatus(
  phase: MandyPhase,
  input?: { toast?: string | null; completed?: boolean },
): MandyOverlayStatus {
  if (phase === "disconnected") return "DISCONNECTED";
  if (phase === "listening") return "LISTENING";
  if (phase === "speaking" || phase === "greeting") return "SPEAKING";
  if (phase === "thinking" || phase === "working" || phase === "hearing" || phase === "starting") return "THINKING";
  if (input?.toast || input?.completed) return "DONE";
  return "READY";
}
