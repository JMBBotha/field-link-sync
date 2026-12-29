import { describe, expect, it } from "vitest";
import { prepareRealtimeSession, turnDetectionFor } from "../../supabase/functions/_shared/mandyRealtime";
import { waitForFinishUtterance } from "@/lib/mandy/waitForFinish";
import { bargeIn, shouldForwardMic } from "@/lib/mandy/realtimeTurn";

describe("Don't interrupt me", () => {
  it("defaults off and lengthens the pause when on", () => {
    expect(turnDetectionFor(false)).toEqual({ type: "server_vad" });
    expect(turnDetectionFor(true)).toMatchObject({ type: "server_vad", silence_duration_ms: 1400, interrupt_response: false });
    const prepared = prepareRealtimeSession({
      tier: "admin", parent: false, botName: "Mandy", companyName: "Massair", tools: [], context: {}, waitForFinish: true,
    });
    expect(prepared.session.turn_detection.silence_duration_ms).toBe(1400);
    expect(prepared.session.turn_detection.interrupt_response).toBe(false);
  });

  it("hears the spoken toggle and holds barge-in while she is talking", () => {
    expect(waitForFinishUtterance("Don't interrupt me")).toBe(true);
    expect(waitForFinishUtterance("wait until I finish")).toBe(true);
    expect(waitForFinishUtterance("you can interrupt me")).toBe(false);
    expect(waitForFinishUtterance("open the last quote")).toBeNull();
    expect(bargeIn("speaking", true).stopPlayback).toBe(false);
    expect(shouldForwardMic({ speaking: true, level: 0.9, latched: false, waitForFinish: true }).forward).toBe(false);
  });
});
