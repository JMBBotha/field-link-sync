import { describe, expect, it } from "vitest";
import { jobProgress, jobSteps, markStepAction } from "@/lib/jobProgress";

describe("job progress", () => {
  it("booked job waits for on site", () => {
    const s = jobSteps({ status: "scheduled", quote_id: "q1", scheduled_for: "2026-12-16T08:00:00+02:00" });
    expect(s.map((x) => x.done)).toEqual([true, true, true, false, false, false]);
    expect(jobProgress(s)).toMatchObject({ done: 3, total: 6, next: { key: "on_site" } });
    expect(markStepAction(s, false)).toBe("in_progress");
  });
  it("on site job finishes next", () => {
    const s = jobSteps({ status: "in_progress", quote_id: "q1", scheduled_for: "x", started_at: "y" });
    expect(markStepAction(s, false)).toBe("completed");
  });
  it("finished job waits for invoice, read-only", () => {
    const s = jobSteps({ status: "completed", quote_id: "q1", scheduled_for: "x" });
    expect(jobProgress(s).next?.key).toBe("invoiced");
    expect(markStepAction(s, false)).toBeNull();
    expect(jobSteps({ status: "completed", invoice: { status: "sent" } }).every((x) => x.done)).toBe(true);
    expect(jobSteps({ status: "completed", invoice: { status: "draft" } })[5].done).toBe(false);
  });
  it("unbooked job needs booking (read-only) and service calls skip Quoted", () => {
    const s = jobSteps({ status: "pending" });
    expect(s[1].done).toBe(true);
    expect(jobProgress(s).next?.key).toBe("booked");
    expect(markStepAction(s, false)).toBeNull();
  });
  it("cancelled jobs never change", () => {
    expect(markStepAction(jobSteps({ status: "scheduled", scheduled_for: "x" }), true)).toBeNull();
  });
});
