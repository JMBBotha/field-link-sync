import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canVoidInvoice, invoiceIsVoid, voidInvoiceBlockReason } from "@/lib/voidInvoice";
import { countAdminHome, MASSAIR_CT_ID } from "@/lib/adminHomeCount";

describe("void invoice flow", () => {
  it("lets an admin void a draft or sent invoice with no payments", () => {
    expect(canVoidInvoice({ isAdmin: true, companyWritable: true, status: "draft", amountPaid: 0, paymentCount: 0 })).toBe(true);
    expect(canVoidInvoice({ isAdmin: true, companyWritable: true, status: "sent", amountPaid: 0, paymentCount: 0 })).toBe(true);
    expect(canVoidInvoice({ isAdmin: false, companyWritable: true, status: "sent", amountPaid: 0 })).toBe(false);
  });

  it("blocks payments and points to a credit note", () => {
    expect(voidInvoiceBlockReason({ status: "sent", amountPaid: 100 })).toMatch(/credit note/);
    expect(voidInvoiceBlockReason({ status: "partially_paid", amountPaid: 0, paymentCount: 1 })).toMatch(/credit note/);
    expect(canVoidInvoice({ isAdmin: true, companyWritable: true, status: "paid", amountPaid: 500 })).toBe(false);
  });

  it("keeps void invoices out of admin home receivables", () => {
    const counts = countAdminHome({
      companyId: MASSAIR_CT_ID,
      invoices: [
        { id: "live", company_id: MASSAIR_CT_ID, status: "sent", grand_total: 1000, sent_at: "2026-12-01" },
        { id: "void", company_id: MASSAIR_CT_ID, status: "void", grand_total: 9000, sent_at: "2026-12-01" },
      ],
    });
    const owed = JSON.stringify(counts);
    expect(owed).not.toMatch(/9000/);
    expect(invoiceIsVoid("void")).toBe(true);
  });

  it("migration keeps the invoice number and records who, when and why", () => {
    const sql = readFileSync("supabase/migrations/20261229210000_void_invoice_and_wait_for_finish.sql", "utf8");
    expect(sql).toContain("void_invoice");
    expect(sql).toContain("void_reason");
    expect(sql).toContain("voided_at");
    expect(sql).toContain("voided_by");
    expect(sql).toContain("invoice_number");
    expect(sql).toContain("credit note");
    expect(sql).toContain("payment_followups");
    expect(sql).toContain("mandy_wait_for_finish");
    expect(sql).not.toMatch(/DELETE FROM public\.invoices/i);
    expect(sql).not.toMatch(/invoice_number\s*=/);
  });
});
