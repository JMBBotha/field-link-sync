import { describe, expect, it } from "vitest";
import { STAGE_BAR, colSummary, dealNote } from "@/lib/pipelineLook";

const deal = (days: number, flags: any[] = []) => ({ stage: "sent" as any, days, flags });

describe("pipeline look", () => {
  it("keeps orange for money only", () => {
    expect(STAGE_BAR.invoiced).toBe("#C2410C");
    expect(Object.entries(STAGE_BAR).filter(([, c]) => c === "#C2410C").map(([k]) => k)).toEqual(["invoiced"]);
  });
  it("writes follow-up notes", () => {
    expect(dealNote(deal(1), "quote")).toEqual({ text: "Follow up in 2 days", overdue: false });
    expect(dealNote(deal(2), "quote")?.text).toBe("Follow up tomorrow");
    expect(dealNote(deal(4), "quote")?.text).toBe("Follow up today");
    expect(dealNote(deal(9, ["stale"]), "quote")).toEqual({ text: "Overdue: follow up, 9 days waiting", overdue: true });
    expect(dealNote(deal(5, ["no_view"]), "quote")?.text).toBe("Not opened yet, 5 days");
    expect(dealNote(deal(5, ["expired"]), "quote")?.overdue).toBe(true);
    expect(dealNote(deal(1), "accepted")?.text).toBe("Book the job");
    expect(dealNote(deal(4), "accepted")).toEqual({ text: "Accepted 4 days ago, not booked", overdue: true });
    expect(dealNote(deal(12), "invoiced")?.text).toBe("Overdue: unpaid 12 days");
    expect(dealNote(deal(1), "invoiced")?.text).toBe("Waiting for payment, 1 day");
    expect(dealNote(deal(3), "paid")).toBeNull();
  });
  it("sums columns", () => {
    expect(colSummary([{ value: 100 }, { value: 250.5 }, { value: NaN }])).toEqual({ count: 3, total: 350.5 });
    expect(colSummary([])).toEqual({ count: 0, total: 0 });
  });
});
