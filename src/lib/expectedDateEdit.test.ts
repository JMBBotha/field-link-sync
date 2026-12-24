import { describe, expect, it } from "vitest";
import { invoicePageDateControls, remainingIsRetention, shownRetentionDate } from "./expectedDateEdit";

describe("retention expected date", () => {
  it("House 88 remaining holdback is retention, and the deposit date is not the retention date", () => {
    expect(remainingIsRetention(72605.46, 76426.79, 3821.33)).toBe(true);
    expect(remainingIsRetention(38213.4, 76426.79, 38213.39)).toBe(false);
    expect(shownRetentionDate({
      expected_retention_date: "2027-01-15",
      expected_final_date: null,
      due_date: "2026-12-01",
      due_date_source: "manual",
    })).toBe("2027-01-15");
    expect(shownRetentionDate({
      expected_retention_date: null,
      expected_final_date: null,
      due_date: "2026-12-01",
      due_date_source: "manual",
    })).toBe("2026-12-01");
  });
});

describe("invoice page date controls", () => {
  it("House 32 retention-only hides Due Change and Expected final payment", () => {
    const controls = invoicePageDateControls({
      status: "partially_paid",
      paid: 50801.94,
      total: 56446.60,
      balance: 5644.66,
      depositAmount: 0,
      notes: "Retention held",
    });
    expect(controls).toEqual({ retentionOnly: true, showDueChange: false, showExpectedFinal: false });
  });

  it("keeps Due Change on a no-deposit invoice whose final balance is still outstanding, and hides the second final-date card", () => {
    const controls = invoicePageDateControls({
      status: "sent",
      paid: 0,
      total: 20000,
      balance: 20000,
      depositAmount: 0,
    });
    expect(controls).toEqual({ retentionOnly: false, showDueChange: true, showExpectedFinal: false });
  });

  it("keeps Expected final payment on a deposit invoice whose final balance is still outstanding", () => {
    const controls = invoicePageDateControls({
      status: "partially_paid",
      paid: 10000,
      total: 20000,
      balance: 10000,
      depositAmount: 10000,
    });
    expect(controls).toEqual({ retentionOnly: false, showDueChange: false, showExpectedFinal: true });
  });
});
