import { describe, expect, it } from "vitest";
import { commissionScopeRepId, depositPaid, randOrZero, rollupCommission, type InvoiceLite, type ProfitLite, type QuoteLite } from "./repCommission";
import type { TrackerRow } from "./salesTracker";

const quote = (p: Partial<QuoteLite> & { id: string }): QuoteLite => ({
  status: "accepted", sales_engineer_id: "thabo", ...p,
});
const profit = (id: string, commission: number, rep = "thabo"): ProfitLite => ({ quote_id: id, commission, rep_id: rep });
const inv = (quote_id: string, p: Partial<InvoiceLite> = {}): InvoiceLite => ({
  quote_id, status: "sent", paid_date: null, amount_paid: 0, ...p,
});
const tracker = (p: Partial<TrackerRow>): TrackerRow => ({
  grp: "pipeline", frozen: false, snapshot_id: null, quote_id: "q", quote_number: "Q-1",
  rep_id: "thabo", rep_name: "Thabo", percent: 50, items_sell_ex_vat: 1000, items_cost: 600,
  items_profit: 400, commission: 200, unknown_cost_count: 0, accepted_at: null, earned_at: null,
  invoice_paid_date: null, paid_at: null, ...p,
});

describe("rep commission roll-up", () => {
  it("shows R 0 when there is no data", () => {
    const r = rollupCommission({
      viewer: { role: "admin", userId: "admin" },
      quotes: [], invoices: [], profits: {},
    });
    expect(r).toEqual({ payable: 0, pending: 0, accepted: 0, quoted: 0, acceptedLabel: "0 / 0" });
    expect(randOrZero(0)).toBe("R 0");
    expect(randOrZero(null)).toBe("R 0");
  });

  it("puts deposit-paid accepted quotes in Payable and quoted work in Pending", () => {
    const r = rollupCommission({
      viewer: { role: "admin", userId: "admin" },
      selectedRepId: "thabo",
      quotes: [
        quote({ id: "a", status: "accepted" }),
        quote({ id: "b", status: "accepted" }),
        quote({ id: "c", status: "sent" }),
        quote({ id: "d", status: "viewed" }),
        quote({ id: "e", status: "draft" }),
      ],
      invoices: [inv("a", { status: "paid", paid_date: "2026-12-01" }), inv("b")],
      profits: {
        a: profit("a", 8000),
        b: profit("b", 2450),
        c: profit("c", 3000),
        d: profit("d", 1800),
        e: profit("e", 9999),
      },
    });
    expect(r.payable).toBe(8000);
    expect(r.pending).toBe(7250);
    expect(r.accepted).toBe(2);
    expect(r.quoted).toBe(4);
    expect(r.acceptedLabel).toBe("2 / 4");
  });

  it("never lets a sales rep see another rep's commission", () => {
    expect(commissionScopeRepId({ role: "sales", userId: "thabo" }, "pieter")).toBe("thabo");
    const r = rollupCommission({
      viewer: { role: "sales", userId: "thabo" },
      selectedRepId: "pieter",
      quotes: [
        quote({ id: "a", sales_engineer_id: "thabo", status: "accepted" }),
        quote({ id: "b", sales_engineer_id: "pieter", status: "accepted" }),
      ],
      invoices: [inv("a", { status: "paid" }), inv("b", { status: "paid" })],
      profits: { a: profit("a", 100, "thabo"), b: profit("b", 900, "pieter") },
    });
    expect(r.payable).toBe(100);
    expect(r.pending).toBe(0);
  });

  it("hides every figure from technicians", () => {
    expect(commissionScopeRepId({ role: "tech", userId: "kyle" })).toBe("none");
    const r = rollupCommission({
      viewer: { role: "tech", userId: "kyle" },
      quotes: [quote({ id: "a" })],
      invoices: [inv("a", { status: "paid" })],
      profits: { a: profit("a", 500) },
    });
    expect(r.payable).toBe(0);
    expect(r.pending).toBe(0);
  });

  it("treats a missing commission amount as 0, never a made-up number", () => {
    const r = rollupCommission({
      viewer: { role: "sales", userId: "thabo" },
      quotes: [quote({ id: "a", status: "sent" })],
      invoices: [],
      profits: { a: profit("a", null as unknown as number) },
    });
    expect(r.pending).toBe(0);
  });

  it("falls back to get_sales_tracker groups when the quotes list is empty", () => {
    const r = rollupCommission({
      viewer: { role: "admin", userId: "admin" },
      quotes: [],
      invoices: [],
      profits: {},
      trackerRows: [
        tracker({ quote_id: "a", grp: "earned", commission: 150 }),
        tracker({ quote_id: "b", grp: "pipeline", commission: 80 }),
        tracker({ quote_id: "c", grp: "paid_out", commission: 20, rep_id: "pieter" }),
      ],
    });
    expect(r.payable).toBe(170);
    expect(r.pending).toBe(80);
  });

  it("detects a paid deposit from status, paid_date, or settled payments", () => {
    expect(depositPaid([inv("a", { status: "paid" })])).toBe(true);
    expect(depositPaid([inv("a", { status: "partially_paid" })])).toBe(true);
    expect(depositPaid([inv("a", { paid_date: "2026-12-02" })])).toBe(true);
    expect(depositPaid([inv("a", { amount_paid: 500 })])).toBe(true);
    expect(depositPaid([inv("a", { status: "void", paid_date: "2026-12-02" })])).toBe(false);
    expect(depositPaid([inv("a")])).toBe(false);
  });
});
