import { describe, expect, it } from "vitest";
import { retentionAttention, retentionExpectedDate, retentionHeldNote, retentionOverdueNote } from "./retentionAttention";

const TODAY = "2026-12-29";
const house88 = {
  status: "partially_paid",
  paid: 72605.46,
  total: 76426.79,
  balance: 3821.33,
  depositAmount: 38213.4,
  notes: "Retention held",
  today: TODAY,
  unpaidAfterCompletion: true,
};

describe("retention attention", () => {
  it("House 88: retention-only with a future expected date is held, not unpaid after completion", () => {
    const a = retentionAttention({ ...house88, retentionDate: "2027-02-01" });
    expect(a.retentionOnly).toBe(true);
    expect(a.held).toBe(true);
    expect(a.overdue).toBe(false);
    expect(a.showUnpaidAfterCompletion).toBe(false);
    expect(a.canRemind).toBe(false);
    expect(a.note).toBe("Retention R 3 821,33 held until 1 Feb 2027");
  });

  it("retention-only with a date still today stays held", () => {
    const a = retentionAttention({ ...house88, retentionDate: TODAY });
    expect(a.held).toBe(true);
    expect(a.canRemind).toBe(false);
    expect(a.showUnpaidAfterCompletion).toBe(false);
  });

  it("retention-only with a date set and no day stored stays held and does not chase", () => {
    const a = retentionAttention({ ...house88, retentionDate: null });
    expect(a.held).toBe(true);
    expect(a.canRemind).toBe(false);
    expect(a.note).toBe("Retention R 3 821,33 held");
  });

  it("retention-only past the expected date is overdue and may remind", () => {
    const a = retentionAttention({ ...house88, retentionDate: "2026-12-01" });
    expect(a.held).toBe(false);
    expect(a.overdue).toBe(true);
    expect(a.showUnpaidAfterCompletion).toBe(false);
    expect(a.canRemind).toBe(true);
    expect(a.note).toBe("Retention overdue since 1 Dec 2026");
  });

  it("a real unpaid balance still uses the unpaid-after-completion reminder", () => {
    const a = retentionAttention({
      status: "partially_paid",
      paid: 38213.4,
      total: 76426.79,
      balance: 38213.39,
      depositAmount: 38213.4,
      today: TODAY,
      unpaidAfterCompletion: true,
      retentionDate: "2027-02-01",
    });
    expect(a.retentionOnly).toBe(false);
    expect(a.held).toBe(false);
    expect(a.showUnpaidAfterCompletion).toBe(true);
    expect(a.canRemind).toBe(true);
    expect(a.note).toBeNull();
  });

  it("a partial payment that is not retention keeps the existing unpaid path", () => {
    const a = retentionAttention({
      status: "partially_paid",
      paid: 10000,
      total: 20000,
      balance: 10000,
      depositAmount: 10000,
      today: TODAY,
      unpaidAfterCompletion: true,
    });
    expect(a.retentionOnly).toBe(false);
    expect(a.showUnpaidAfterCompletion).toBe(true);
    expect(a.canRemind).toBe(true);
  });

  it("paid, void, and a zero balance are not retention attention", () => {
    expect(retentionAttention({ ...house88, status: "paid", balance: 0, paid: 76426.79, retentionDate: "2027-02-01" }).retentionOnly).toBe(false);
    expect(retentionAttention({ ...house88, status: "void", retentionDate: "2027-02-01" }).held).toBe(false);
  });

  it("reads the stored retention date ahead of the final fallbacks", () => {
    expect(retentionExpectedDate({
      expected_retention_date: "2027-02-01",
      expected_final_date: "2026-12-01",
      due_date: "2026-11-04",
      due_date_source: "manual",
    })).toBe("2027-02-01");
    expect(retentionHeldNote(3821.33, "2027-02-01")).toBe("Retention R 3 821,33 held until 1 Feb 2027");
    expect(retentionOverdueNote("2026-12-01")).toBe("Retention overdue since 1 Dec 2026");
  });
});
