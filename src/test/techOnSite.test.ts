import { describe, expect, it } from "vitest";
import { onSiteSteps, readOnSiteTicks } from "@/lib/techOnSite";

describe("tech on-site steps", () => {
  it("booked job: nothing done but materials when there are none", () => {
    const s = onSiteSteps({ status: "scheduled", packed: 0, packTotal: 0, ticks: {} });
    expect(s.map((x) => x.done)).toEqual([false, true, false, false, false]);
    expect(s[1].hint).toBe("No materials on this job's quote");
  });
  it("started job with partial packing and local ticks", () => {
    const s = onSiteSteps({ status: "in_progress", packed: 3, packTotal: 4, ticks: { installed: true } });
    expect(s.map((x) => x.done)).toEqual([true, false, true, false, false]);
    expect(s[1].hint).toBe("3 of 4 packed");
  });
  it("completed job is all done", () => {
    expect(onSiteSteps({ status: "completed", packed: 0, packTotal: 2, ticks: {} }).filter((x) => x.key !== "materials").every((x) => x.done)).toBe(true);
  });
  it("reads only the two local ticks", () => {
    expect(readOnSiteTicks('{"installed":true,"tested":"yes","x":1}')).toEqual({ installed: true, tested: false });
    expect(readOnSiteTicks("not json")).toEqual({});
    expect(readOnSiteTicks(null)).toEqual({ installed: false, tested: false });
  });
});
