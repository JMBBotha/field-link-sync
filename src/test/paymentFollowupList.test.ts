import { describe, expect, it } from "vitest";
import {
  filterFollowupsStillDue,
  followupAmountDue,
  invoiceAllowsFollowup,
  openFollowupsStillDue,
} from "@/lib/paymentFollowupList";

const CT = "company-ct";
const IND = "company-ind";

const unpaid = { id: "inv-open", status: "sent", grand_total: 1000, archived_at: null, company_id: CT };
const paid = { id: "inv-paid", status: "paid", grand_total: 800, archived_at: null, company_id: CT };
const voided = { id: "inv-void", status: "void", grand_total: 500, archived_at: null, company_id: CT };
const archived = { id: "inv-arch", status: "sent", grand_total: 400, archived_at: "2026-11-20T00:00:00Z", company_id: CT };
const zeroDue = { id: "inv-zero", status: "sent", grand_total: 600, archived_at: null, company_id: CT };
const otherCo = { id: "inv-ind", status: "sent", grand_total: 900, archived_at: null, company_id: IND };

describe("payment follow-up listing filter", () => {
  it("amount due matches settled payments and treats a null status as paid", () => {
    expect(followupAmountDue(unpaid, [{ invoice_id: unpaid.id, amount: 200, status: "paid" }])).toBe(800);
    expect(followupAmountDue(zeroDue, [{ invoice_id: zeroDue.id, amount: 600, status: null }])).toBe(0);
    expect(followupAmountDue(unpaid, [{ invoice_id: unpaid.id, amount: 1000, status: "pending" }])).toBe(1000);
  });

  it("keeps a draft only while the invoice is open and still has money due", () => {
    expect(invoiceAllowsFollowup(unpaid, [], CT)).toBe(true);
    expect(invoiceAllowsFollowup(paid, [{ invoice_id: paid.id, amount: 800, status: "paid" }], CT)).toBe(false);
    expect(invoiceAllowsFollowup(voided, [], CT)).toBe(false);
    expect(invoiceAllowsFollowup({ ...unpaid, status: "cancelled" }, [], CT)).toBe(false);
    expect(invoiceAllowsFollowup({ ...unpaid, status: "archived" }, [], CT)).toBe(false);
    expect(invoiceAllowsFollowup(archived, [], CT)).toBe(false);
    expect(invoiceAllowsFollowup(zeroDue, [{ invoice_id: zeroDue.id, amount: 600, status: "succeeded" }], CT)).toBe(false);
    expect(invoiceAllowsFollowup(null, [], CT)).toBe(false);
  });

  it("never lists a pending or approved draft for a paid invoice, and never crosses companies", () => {
    const rows = [
      { id: "f-open", invoice_id: unpaid.id, company_id: CT, status: "pending" },
      { id: "f-paid", invoice_id: paid.id, company_id: CT, status: "pending" },
      { id: "f-approved-paid", invoice_id: paid.id, company_id: CT, status: "approved" },
      { id: "f-zero", invoice_id: zeroDue.id, company_id: CT, status: "approved" },
      { id: "f-declined", invoice_id: unpaid.id, company_id: CT, status: "declined" },
      { id: "f-cross", invoice_id: otherCo.id, company_id: CT, status: "pending" },
      { id: "f-ind", invoice_id: otherCo.id, company_id: IND, status: "pending" },
    ];
    const invoices = [unpaid, paid, zeroDue, otherCo];
    const payments = [
      { invoice_id: paid.id, amount: 800, status: "paid" },
      { invoice_id: zeroDue.id, amount: 600, status: "completed" },
    ];
    expect(openFollowupsStillDue(rows, invoices, payments).map((r) => r.id)).toEqual(["f-open", "f-ind"]);
  });

  it("filterFollowupsStillDue loads invoices and payments, then hides settled drafts", async () => {
    const tables: Record<string, unknown[]> = {
      invoices: [unpaid, paid],
      payments: [{ invoice_id: paid.id, amount: 800, status: "paid" }],
    };
    const db = {
      from: (t: string) => {
        const b = {
          select: () => b,
          in: () => b,
          then: (ok: (v: { data: unknown[]; error: null }) => unknown) => ok({ data: tables[t] ?? [], error: null }),
        };
        return b;
      },
    };
    const kept = await filterFollowupsStillDue(db, [
      { id: "f1", invoice_id: unpaid.id, company_id: CT, status: "pending" },
      { id: "f2", invoice_id: paid.id, company_id: CT, status: "pending" },
    ]);
    expect(kept.map((r) => r.id)).toEqual(["f1"]);
  });
});
