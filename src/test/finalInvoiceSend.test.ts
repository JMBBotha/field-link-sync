import { describe, it, expect } from "vitest";
import { finalSentLabel, finalInvoiceWhatsAppUrl } from "@/lib/invoiceMoney";
import { filterInvoices } from "@/lib/drilldown";

describe("final invoice send", () => {
  it("label shows SAST time and channel", () => {
    expect(finalSentLabel({ final_sent_at: null })).toBeNull();
    const l = finalSentLabel({ final_sent_at: "2026-10-30T17:52:00Z", final_sent_channel: "whatsapp" })!;
    expect(l).toMatch(/^Final invoice sent 30 Oct/);
    expect(l).toContain("19:52");
    expect(l).toMatch(/via WhatsApp$/);
  });
  it("WhatsApp link uses the balance and a 27 number", () => {
    const u = finalInvoiceWhatsAppUrl({ invoice_number: "INV-042", customer_name: "Marina", customer_phone: "082 600 5644" }, 6412.2)!;
    expect(u.startsWith("https://wa.me/27826005644?text=")).toBe(true);
    expect(decodeURIComponent(u)).toMatch(/Balance due: R 6.412,20|Balance due: R 6 412,20|Balance due: R 6,412.20/);
    expect(finalInvoiceWhatsAppUrl({ customer_phone: "" }, 1)).toBeNull();
  });
  it("part-paid counts as Unpaid and Sent", () => {
    const rows = [{ status: "partially_paid" }, { status: "sent" }, { status: "paid" }] as any[];
    expect(filterInvoices(rows, { state: "unpaid" })).toHaveLength(2);
    expect(filterInvoices(rows, { state: "sent" })).toHaveLength(2);
    expect(filterInvoices(rows, { state: "paid" })).toHaveLength(1);
  });
});

import { readFileSync } from "fs";
describe("final invoice email (Johan 30 Oct 20:29)", () => {
  const src = readFileSync("src/components/invoicing/FinalInvoiceSendDialog.tsx", "utf8");
  it("defaults to email with a preview step, WhatsApp stays", () => {
    expect(src).toContain('p_mode: "preview"');
    expect(src).toContain('p_mode: "send"');
    expect(src).toContain("Send by WhatsApp instead");
    expect(src).toContain("Emailed to ${emailed.to} at");
  });
  it("does not offer Send final invoice while only retention is held", () => {
    expect(src).toContain("retentionOnly");
    expect(src).toContain("Waiting on retention");
    const page = readFileSync("src/components/invoicing/InvoiceDetailPage.tsx", "utf8");
    expect(page).toContain("dateControls.retentionOnly");
    expect(page).toContain("Waiting on retention");
    expect(page).toContain("retentionAttention");
  });
  it("retention held migration skips reminder_due until the retention date", () => {
    const sql = readFileSync("supabase/migrations/20261229080000_retention_held_until_date.sql", "utf8");
    expect(sql).toContain("_inv_retention_waiting");
    expect(sql).toContain("not public._inv_retention_waiting(p_invoice)");
    expect(readFileSync("supabase/rollback/20261229080000_retention_held_until_date_rollback.sql", "utf8")).toContain("DROP FUNCTION IF EXISTS public._inv_retention_waiting(uuid);");
  });
  it("sales_next_steps skips retention-only invoices in rule 8", () => {
    const sql = readFileSync("supabase/migrations/20261227120000_sales_next_steps_retention_only.sql", "utf8");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public._inv_retention_only");
    expect(sql).toContain("and not public._inv_retention_only(i.id)");
    expect(sql).toContain("Does not change invoice rows");
    const rollback = readFileSync("supabase/rollback/20261227120000_sales_next_steps_retention_only_rollback.sql", "utf8");
    expect(rollback).toContain("DROP FUNCTION IF EXISTS public._inv_retention_only(uuid);");
    expect(rollback).not.toContain("_inv_retention_only(i.id)");
  });
  it("migration builds the subject and never prints Ind CC / old number", () => {
    const sql = readFileSync("supabase/migrations/20261030210000_final_invoice_email.sql", "utf8");
    expect(sql).toContain("'Final invoice ' || coalesce(inv.invoice_number,'') || ' - balance '");
    expect(sql).toContain("interval '10 minutes'");
    expect(sql).toMatch(/Ind\\\.\?\\s\*CC/);
  });
});
