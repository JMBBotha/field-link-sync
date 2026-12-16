import { describe, expect, it } from "vitest";
import { applyBellFilter, bellActionLabel, isMoney, isNeedsAction } from "@/lib/bellActions";

describe("bell actions", () => {
  it("flags alerts that need action", () => {
    expect(isNeedsAction("new_lead", "leads")).toBe(true);
    expect(isNeedsAction("quote_accepted", "quotes")).toBe(true);
    expect(isNeedsAction("quote_viewed", "quotes")).toBe(false);
    expect(isNeedsAction("anything", "walda")).toBe(true);
  });
  it("flags money alerts", () => {
    expect(isMoney("payment_received", "other")).toBe(true);
    expect(isMoney("x", "invoices")).toBe(true);
    expect(isMoney("job_status_change", "jobs")).toBe(false);
  });
  it("filters", () => {
    const list = [{ type: "new_lead", s: "leads" }, { type: "payment_received", s: "invoices" }, { type: "job_status_change", s: "jobs" }] as const;
    const sec = (n: (typeof list)[number]) => n.s as any;
    expect(applyBellFilter([...list], "action", sec).map((n) => n.type)).toEqual(["new_lead"]);
    expect(applyBellFilter([...list], "money", sec).map((n) => n.type)).toEqual(["payment_received"]);
    expect(applyBellFilter([...list], "all", sec)).toHaveLength(3);
  });
  it("labels buttons without client names", () => {
    expect(bellActionLabel("quote_accepted", "quotes")).toBe("Book job");
    expect(bellActionLabel("new_lead", "leads")).toBe("Open lead");
    expect(bellActionLabel("invoice_sent", "invoices")).toBe("Open invoice");
    expect(bellActionLabel("misc", "other")).toBeNull();
  });
});
