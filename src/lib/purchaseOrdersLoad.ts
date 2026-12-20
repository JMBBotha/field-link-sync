import { supabase } from "@/integrations/supabase/client";
import type { PoLine, PoRow } from "@/lib/purchaseOrders";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

const COLS = "id, po_number, status, source, supplier_id, supplier_emails, supplier_account_number, client_name, quote_id, job_id, invoice_id, deliver_to, notes, subtotal, vat_amount, total, created_at, sent_at, received_at, supplier:suppliers(name, trading_name), quote:quotes(quote_number), invoice:invoices(invoice_number), lines:purchase_order_items(id, model_code, description, qty, unit_cost_excl_vat, line_total_excl_vat, sort_order)";

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? v[0] ?? null : v ?? null;
}

export function toPoRow(raw: any): PoRow {
  const supplier = one<{ name?: string | null; trading_name?: string | null }>(raw.supplier);
  const lines: PoLine[] = [...(raw.lines || [])]
    .sort((a: any, b: any) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
    .map((l: any) => ({ id: l.id, model_code: l.model_code, description: l.description, qty: Number(l.qty), unit_cost_excl_vat: Number(l.unit_cost_excl_vat), line_total_excl_vat: Number(l.line_total_excl_vat) }));
  return {
    id: raw.id, po_number: raw.po_number, status: raw.status, source: raw.source, supplier_id: raw.supplier_id,
    supplier_name: (supplier?.trading_name || supplier?.name || null), supplier_emails: raw.supplier_emails || [],
    supplier_account_number: raw.supplier_account_number, client_name: raw.client_name,
    quote_id: raw.quote_id, quote_number: one<{ quote_number?: string }>(raw.quote)?.quote_number || null,
    job_id: raw.job_id, invoice_id: raw.invoice_id, invoice_number: one<{ invoice_number?: string }>(raw.invoice)?.invoice_number || null,
    deliver_to: raw.deliver_to, notes: raw.notes, subtotal: Number(raw.subtotal), vat_amount: Number(raw.vat_amount), total: Number(raw.total),
    created_at: raw.created_at, sent_at: raw.sent_at, received_at: raw.received_at, lines,
  };
}

/** Office-only by RLS (po_office_ok). */
export async function loadPurchaseOrders(companyId: string, opts: { quoteId?: string } = {}): Promise<PoRow[]> {
  let q = db.from("purchase_orders").select(COLS).eq("company_id", companyId);
  if (opts.quoteId) q = q.eq("quote_id", opts.quoteId).neq("status", "cancelled");
  const { data, error } = await q.order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return (data || []).map(toPoRow);
}

export async function setPurchaseOrderStatus(id: string, status: "ordered" | "received" | "cancelled") {
  const { error } = await db.from("purchase_orders").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function createDraftPosForQuote(quoteId: string): Promise<{ created: { id: string; po_number: string }[] }> {
  const { data, error } = await db.rpc("create_draft_pos_for_quote", { p_quote: quoteId });
  if (error) throw error;
  return data || { created: [] };
}

export async function emailPurchaseOrder(id: string) {
  const { data, error } = await supabase.functions.invoke("send-purchase-order", { body: { po_id: id } });
  if (error) throw error;
  if ((data as any)?.error) throw new Error((data as any).error);
  return data;
}
