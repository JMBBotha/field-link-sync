import { describe, it, expect } from "vitest";
import { summarizeInvoices } from "@/lib/invoiceMoney";

describe("summarizeInvoices", () => {
  it("counts a partial deposit as paid and reduces outstanding", () => {
    const s = summarizeInvoices(
      [{ id: "a", status: "partially_paid", grand_total: 21374, due_date: "2099-01-01" } as any],
      [{ invoice_id: "a", amount: 14961.8, status: "paid" }],
    );
    expect(s.outstanding).toBe(6412.2);
    expect(s.paidValue).toBe(14961.8);
    expect(s.paidInvoices).toBe(1);
  });
  it("ignores drafts, voids and failed payments", () => {
    const s = summarizeInvoices(
      [{ id: "d", status: "draft", grand_total: 100 }, { id: "v", status: "void", grand_total: 50 }, { id: "p", status: "sent", grand_total: 200 } as any],
      [{ invoice_id: "p", amount: 200, status: "failed" }],
    );
    expect(s.outstanding).toBe(200);
    expect(s.paidValue).toBe(0);
    expect(s.draft).toBe(1);
  });
});

import { finalInvoiceStep } from "@/lib/invoiceMoney";
describe("finalInvoiceStep", () => {
  const inv = [{ id: "a", invoice_number: "INV-042", status: "partially_paid", grand_total: 21374 }];
  const pay = [{ invoice_id: "a", amount: 14961.8, status: "paid" }];
  it("shows when deposit paid and job completed", () => {
    expect(finalInvoiceStep(inv, pay, [{ status: "completed", invoice_id: "a" }])).toMatchObject({ invoiceId: "a", balance: 6412.2, kind: "send_balance" });
  });
  it("shows (final invoice ready) while job is only scheduled", () => {
    expect(finalInvoiceStep(inv, pay, [{ status: "scheduled" }])).toMatchObject({ invoiceId: "a", balance: 6412.2, jobDone: false });
  });
  it("hidden once fully paid", () => {
    expect(finalInvoiceStep(inv, [{ invoice_id: "a", amount: 21374, status: "paid" }], [{ status: "completed" }])).toBeNull();
  });
  it("hidden without a paid deposit", () => {
    expect(finalInvoiceStep(inv, [], [{ status: "completed" }])).toBeNull();
  });
  it("prefers an unsent draft balance invoice", () => {
    const s = finalInvoiceStep([...inv, { id: "b", invoice_number: "INV-050", status: "draft", grand_total: 6412.2 }], pay, [{ status: "completed" }]);
    expect(s).toMatchObject({ invoiceId: "b", kind: "send_draft" });
  });
  it("does not let another house's unsent draft hijack this job", () => {
    const house88 = {
      id: "inv-88", invoice_number: "0010006", status: "partially_paid", grand_total: 76426.79,
      quote_id: "q-88", project_house_id: "house-88", deposit_amount: 38213.4, sent_at: "2026-11-01T08:00:00Z",
    };
    const house18Draft = {
      id: "inv-18", invoice_number: "0010016", status: "draft", grand_total: 76426.79,
      quote_id: "q-18", project_house_id: "house-18", deposit_amount: 38213.4,
    };
    const payments = [
      { invoice_id: "inv-88", amount: 38213.4, status: "paid" },
      { invoice_id: "inv-88", amount: 34392.06, status: "paid" },
    ];
    const job88 = { id: "job-88", status: "completed", invoice_id: "inv-88", quote_id: "q-88", project_house_id: "house-88" };
    const step = finalInvoiceStep([house88, house18Draft], payments, [job88]);
    expect(step?.invoiceId).not.toBe("inv-18");
    expect(step).toMatchObject({ invoiceId: "inv-88", kind: "waiting_retention", balance: 3821.33 });
  });
  it("hides Send final invoice when a completed job is paid except retention", () => {
    const inv88 = [{
      id: "inv-88", invoice_number: "0010006", status: "partially_paid", grand_total: 76426.79,
      quote_id: "q-88", deposit_amount: 38213.4, sent_at: "2026-11-01T08:00:00Z", notes: "Retention held",
    }];
    const payments = [
      { invoice_id: "inv-88", amount: 38213.4, status: "paid" },
      { invoice_id: "inv-88", amount: 34392.06, status: "paid" },
    ];
    const step = finalInvoiceStep(inv88, payments, [{ status: "completed", invoice_id: "inv-88", quote_id: "q-88" }]);
    expect(step).toMatchObject({ invoiceId: "inv-88", kind: "waiting_retention", balance: 3821.33, jobDone: true });
    expect(step?.kind).not.toBe("send_balance");
    expect(step?.kind).not.toBe("send_draft");
  });
  it("still shows Send final invoice when only the deposit is paid and a real balance remains", () => {
    expect(finalInvoiceStep(inv, pay, [{ status: "completed", invoice_id: "a" }])).toMatchObject({
      invoiceId: "a", balance: 6412.2, kind: "send_balance", jobDone: true,
    });
  });
});
