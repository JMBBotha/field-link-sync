/**
 * Payment follow-up drafts stay listed only while the invoice still has money due.
 * Mirrors DB public._pf_amount_due and the settled-invoice cancel in
 * process_invoice_followups: paid / void / cancelled / archived, archived_at, or
 * nothing left due. Rows stay on their own company_id.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export const FOLLOWUP_CLOSED_STATUSES = ["paid", "void", "cancelled", "archived"] as const;
export const FOLLOWUP_OPEN_STATUSES = ["pending", "approved"] as const;

const SETTLED_PAYMENT = ["paid", "succeeded", "completed"];

export type FollowupListRow = {
  id?: string;
  invoice_id: string;
  company_id?: string | null;
  status: string;
};

export type FollowupInvoice = {
  id: string;
  status?: string | null;
  grand_total?: number | string | null;
  archived_at?: string | null;
  company_id?: string | null;
};

export type FollowupPayment = {
  invoice_id: string;
  amount?: number | string | null;
  status?: string | null;
};

/** Same paid-status rule as public._pf_amount_due: null status counts as paid. */
export function followupAmountDue(inv: FollowupInvoice, payments: FollowupPayment[]): number {
  const paid = (payments || []).reduce((sum, p) => {
    const st = String(p.status ?? "paid").toLowerCase();
    return SETTLED_PAYMENT.includes(st) ? sum + (Number(p.amount) || 0) : sum;
  }, 0);
  return Math.max(0, Math.round(((Number(inv.grand_total) || 0) - paid) * 100) / 100);
}

export function invoiceAllowsFollowup(
  inv: FollowupInvoice | null | undefined,
  payments: FollowupPayment[],
  followupCompanyId?: string | null,
): boolean {
  if (!inv) return false;
  if (followupCompanyId && inv.company_id && followupCompanyId !== inv.company_id) return false;
  if (inv.archived_at) return false;
  if ((FOLLOWUP_CLOSED_STATUSES as readonly string[]).includes(String(inv.status || "").toLowerCase())) return false;
  return followupAmountDue(inv, payments) > 0;
}

export function openFollowupsStillDue<T extends FollowupListRow>(
  rows: T[],
  invoices: FollowupInvoice[],
  payments: FollowupPayment[],
): T[] {
  const invBy = new Map((invoices || []).map((i) => [i.id, i]));
  const payBy = new Map<string, FollowupPayment[]>();
  for (const p of payments || []) payBy.set(p.invoice_id, [...(payBy.get(p.invoice_id) || []), p]);
  return (rows || []).filter((r) => {
    if (!(FOLLOWUP_OPEN_STATUSES as readonly string[]).includes(r.status)) return false;
    return invoiceAllowsFollowup(invBy.get(r.invoice_id), payBy.get(r.invoice_id) || [], r.company_id);
  });
}

/** Load invoices + payments for these drafts and drop any whose invoice is settled. */
export async function filterFollowupsStillDue<T extends FollowupListRow>(db: any, rows: T[]): Promise<T[]> {
  const open = (rows || []).filter((r) => (FOLLOWUP_OPEN_STATUSES as readonly string[]).includes(r.status));
  const ids = [...new Set(open.map((r) => r.invoice_id).filter(Boolean))];
  if (!ids.length) return [];
  const [invRes, payRes] = await Promise.all([
    db.from("invoices").select("id, status, grand_total, archived_at, company_id").in("id", ids),
    db.from("payments").select("invoice_id, amount, status").in("invoice_id", ids),
  ]);
  if (invRes.error) throw invRes.error;
  if (payRes.error) throw payRes.error;
  return openFollowupsStillDue(open, invRes.data || [], payRes.data || []);
}
