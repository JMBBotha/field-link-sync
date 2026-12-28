import { describe, it, expect } from "vitest";
import {
  deriveSiteProgress, markStageDone, resetStage, bookStage, readOverrides, withOverrides, stepWritesFor, finalClaimReceived,
  type StepLike,
} from "@/lib/siteProgress";

const steps = (done: string[], extra: StepLike[] = []): StepLike[] => [
  ...["first_fit", "piping", "units", "commissioning"].map((k) => ({ id: k, step_key: k, label: k, done: done.includes(k), done_at: done.includes(k) ? "2026-11-20T08:00:00Z" : null })),
  ...extra,
];
const states = (p: ReturnType<typeof deriveSiteProgress>) => p.stages.map((s) => s.state);

// House 21 / invoice 0010012: deposit + later payment received, only retention left, first fit ticked, job never marked done.
const house21 = { steps: steps(["first_fit"]), total: 76426.79, paid: 73053.72, balance: 3373.07, jobDone: null, installAt: null, status: "partially_paid" };

describe("site progress derivation", () => {
  it("retention-only / Claim 2 paid house shows all 3 done and Commissioned (House 21)", () => {
    const p = deriveSiteProgress(house21);
    expect(states(p)).toEqual(["done", "done", "done"]);
    expect(p.summary).toBe("3/3 · Commissioned");
    expect(p.badge).toBe("Commissioned");
    expect(p.percent).toBe(100);
  });

  it("fully paid house is Commissioned", () => {
    const p = deriveSiteProgress({ steps: steps([]), total: 1000, paid: 1000, balance: 0 });
    expect(p.badge).toBe("Commissioned");
  });

  it("first fit done, final not paid: Piping done, Units and Commission pending", () => {
    const p = deriveSiteProgress({ steps: steps(["first_fit"]), total: 1000, paid: 500, balance: 500 });
    expect(states(p)).toEqual(["done", "pending", "pending"]);
    expect(p.summary).toBe("1/3 · Piping done");
    expect(p.badge).toBe("Piping done");
    expect(p.percent).toBe(33);
  });

  it("unpaid and nothing ticked: all pending, calm", () => {
    const p = deriveSiteProgress({ steps: steps([]), total: 1000, paid: 0, balance: 1000 });
    expect(states(p)).toEqual(["pending", "pending", "pending"]);
    expect(p.tone).toBe("pending");
    expect(p.summary).not.toMatch(/not booked/i);
  });

  it("a booked installation shows Units booked in the active tone", () => {
    const p = deriveSiteProgress({ steps: steps(["first_fit"]), total: 1000, paid: 500, balance: 500, installAt: "2026-12-30T08:00:00+02:00" });
    expect(states(p)).toEqual(["done", "booked", "pending"]);
    expect(p.summary).toBe("1/3 · Units booked");
    expect(p.tone).toBe("active");
  });

  it("units ticked implies piping done; commissioning ticked implies all done", () => {
    expect(states(deriveSiteProgress({ steps: steps(["units"]), total: 1000, paid: 0 }))).toEqual(["done", "done", "pending"]);
    expect(deriveSiteProgress({ steps: steps(["commissioning"]), total: 1000, paid: 0 }).badge).toBe("Commissioned");
  });

  it("deposit paid alone is not Claim 2", () => {
    expect(finalClaimReceived({ total: 1000, paid: 500, balance: 500 })).toBe(false);
    expect(finalClaimReceived({ total: 1000, paid: 900, balance: 100 })).toBe(true);
  });
});

describe("site progress cascade and undo", () => {
  const apply = (base: StepLike[], o: ReturnType<typeof markStageDone>) => deriveSiteProgress({ steps: withOverrides(base, o), total: 1000, paid: 0, balance: 1000 });

  it("Mark done on Units auto-completes Piping", () => {
    const p = apply(steps([]), markStageDone({}, "units", "2026-12-28"));
    expect(states(p)).toEqual(["done", "done", "pending"]);
    expect(p.summary).toBe("2/3 · Units done");
  });

  it("Mark done on Commission auto-completes Piping and Units (1 tap for a finished house)", () => {
    const o = markStageDone({}, "commission", "2026-12-28");
    const p = apply(steps([]), o);
    expect(states(p)).toEqual(["done", "done", "done"]);
    expect(p.badge).toBe("Commissioned");
    expect(stepWritesFor(o, p).done).toEqual(expect.arrayContaining(["first_fit", "units", "commissioning"]));
  });

  it("Undo / Reset on a retention-only house sticks (payment fallback does not re-fill it)", () => {
    const o = resetStage({}, "commission");
    const saved = withOverrides(house21.steps, o);
    expect(readOverrides(saved).commission?.state).toBe("pending");
    const p = deriveSiteProgress({ ...house21, steps: saved });
    expect(states(p)).toEqual(["done", "done", "pending"]);
    expect(p.badge).toBe("Units done");
  });

  it("Undo / Reset on Piping resets all three stages", () => {
    const p = deriveSiteProgress({ ...house21, steps: withOverrides(house21.steps, resetStage({}, "piping")) });
    expect(states(p)).toEqual(["pending", "pending", "pending"]);
  });

  it("Booked override shows booked, and the hidden row is ignored as a step tick", () => {
    const saved = withOverrides(steps(["first_fit"]), bookStage({}, "units", "2026-12-30"));
    const p = deriveSiteProgress({ steps: saved, total: 1000, paid: 500, balance: 500 });
    expect(states(p)).toEqual(["done", "booked", "pending"]);
    expect(saved.find((s) => s.step_key === "site_progress")?.done).toBe(false);
  });
});
