import { describe, expect, it } from "vitest";
import { MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
import { comingInMoney, splitComingInRows } from "@/lib/comingInMoney";
import type { ExpectedRow } from "@/lib/expectedMoney";
import { buildYardHome } from "@/lib/yardView";
import type { Receipt } from "@/lib/cashHealth";

const CT = MASSAIR_CT_ID;
const NOW = new Date("2026-12-29T10:00:00+02:00");

function row(over: Partial<ExpectedRow> & { id: string; amount: number }): ExpectedRow {
  return {
    kind: "final",
    label: over.id,
    amountLabel: String(over.amount),
    date: "2026-12-20",
    dateLabel: "Final · 20 Dec",
    href: null,
    tap: false,
    overdue: true,
    late: true,
    in7: true,
    in30: true,
    ...over,
  };
}

function invoice(over: Partial<HomeInvoice> & { id: string; grand_total: number }): HomeInvoice {
  return { company_id: CT, status: "sent", sent_at: "2026-11-01", notes: "Final", customer_name: "Client", invoice_number: over.id, ...over };
}

function receipt(over: Partial<Receipt> & { id: string; amount_incl: number }): Receipt {
  return {
    source: "manual", invoice_id: null, quote_id: null, ref: over.id, client: "Added",
    part: "other", vat_incl: 0, expected_date: "2026-12-30", leeway_days: 0, confidence: 60,
    status: "expected", received_date: null, note: null, ...over,
  };
}

describe("coming-in dedupe", () => {
  it("keeps invoice rows and drops a hand entry linked to an invoice already in the card", () => {
    const split = splitComingInRows([
      row({ id: "inv:late1:final", amount: 300000, href: "/admin/invoices/late1" }),
      row({ id: "hand-1", amount: 300000, tap: true, href: "/admin/invoices/late1", label: "Added · Client" }),
      row({ id: "quote:q1:deposit", amount: 8000, kind: "deposit", href: "/admin/estimates/q1", overdue: false, date: "2026-12-31" }),
      row({ id: "hand-2", amount: 1500, tap: true, kind: "other", href: null, date: null, overdue: false, in7: false, in30: false }),
    ]);
    expect(split.invoices.map((item) => item.id)).toEqual(["inv:late1:final"]);
    expect(split.dropped.map((item) => item.id)).toEqual(["hand-1"]);
    expect(split.extras.map((item) => item.id)).toEqual(["quote:q1:deposit", "hand-2"]);
  });

  it("treats a hand entry that replaced the invoice figure as the invoice balance", () => {
    const split = splitComingInRows([
      row({ id: "m1", amount: 5000, tap: true, href: "/admin/invoices/d1", kind: "deposit" }),
    ]);
    expect(split.invoices.map((item) => item.id)).toEqual(["m1"]);
    expect(split.extras).toEqual([]);
    expect(split.dropped).toEqual([]);
  });

  it("does not add a field_lynk receipt on top of the invoice auto figure", () => {
    const model = buildYardHome({
      companyId: CT,
      now: NOW,
      invoices: [invoice({ id: "late1", grand_total: 300000, expected_final_date: "2026-12-05" })],
      bankState: "ready",
      bank: {
        accounts: [{ id: "a", label: "FNB", account_ref: null, include: true, sort: 1 }],
        balances: [{ id: "b", account_id: "a", balance: 1000, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
      },
      booksState: "ready",
      books: {
        receipts: [receipt({ id: "sync", source: "field_lynk", invoice_id: "late1", part: "final", amount_incl: 300000, expected_date: "2026-12-05" })],
        commitments: [],
        allocations: [],
      },
    });
    const picture = comingInMoney(model);
    expect(picture.invoices).toHaveLength(1);
    expect(picture.extras).toHaveLength(0);
    expect(picture.coming30).toBe(300000);
    expect(picture.projected).toBe(301000);
  });

  it("adds an unlinked hand entry once, buckets a dated extra, and keeps an undated extra off the 30-day total", () => {
    const model = buildYardHome({
      companyId: CT,
      now: NOW,
      invoices: [invoice({ id: "late1", grand_total: 1000, expected_final_date: "2026-12-05" })],
      bankState: "ready",
      bank: {
        accounts: [{ id: "a", label: "FNB", account_ref: null, include: true, sort: 1 }],
        balances: [{ id: "b", account_id: "a", balance: 200, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
      },
      booksState: "ready",
      books: {
        receipts: [
          receipt({ id: "linked", invoice_id: "late1", part: "final", amount_incl: 900, expected_date: "2026-12-05" }),
          receipt({ id: "open", invoice_id: null, part: "other", amount_incl: 250, expected_date: "2026-12-30" }),
          receipt({ id: "nodate", invoice_id: null, part: "other", amount_incl: 80, expected_date: null }),
        ],
        commitments: [],
        allocations: [],
      },
    });
    const picture = comingInMoney(model);
    // The linked hand entry replaces the R 1 000 invoice figure, so the invoice bucket is R 900.
    expect(picture.overdue).toBe(900);
    expect(picture.extras.map((item) => item.id).sort()).toEqual(["nodate", "open"]);
    expect(picture.extraIn30).toBe(250);
    expect(picture.extraUndated).toBe(80);
    expect(picture.coming30).toBe(1150);
    expect(picture.projected).toBe(1350);
    expect(picture.dropped).toHaveLength(0);
  });

  it("leaves a later invoice balance out of the 30-day coming-in total", () => {
    const model = buildYardHome({
      companyId: CT,
      now: NOW,
      invoices: [
        invoice({ id: "late1", grand_total: 447268, expected_final_date: "2026-12-05" }),
        invoice({ id: "later", grand_total: 3373, expected_final_date: "2027-02-01" }),
      ],
      bankState: "ready",
      bank: {
        accounts: [{ id: "a", label: "FNB", account_ref: null, include: true, sort: 1 }],
        balances: [{ id: "b", account_id: "a", balance: 0, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
      },
      booksState: "ready",
      books: { receipts: [], commitments: [], allocations: [] },
    });
    const picture = comingInMoney(model);
    expect(picture.invoices).toHaveLength(2);
    expect(picture.coming30).toBe(447268);
    expect(picture.extras).toHaveLength(0);
    expect(model.expected.rows.reduce((sum, item) => sum + item.amount, 0)).toBe(450641);
  });
});
