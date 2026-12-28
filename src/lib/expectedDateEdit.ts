/** Tap-to-save expected dates for a deposit, a final, or retention.
 *  Retention has its own date. Saving it never writes the deposit date.
 *  Amounts and payment statuses are not part of this save. */
import { supabase } from "@/integrations/supabase/client";
import { retentionHeld } from "@/lib/balanceDue";

export type ExpectedDatePart = "deposit" | "final" | "retention";

const money = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100) / 100;

/** Paid more than the first half, with only a small holdback still open. */
export function remainingIsRetention(paid: number, total: number, balance?: number): boolean {
  const invoiced = money(total);
  const received = money(paid);
  const left = balance == null ? money(invoiced - received) : money(balance);
  return invoiced > 0 && received > invoiced * 0.5 + 0.005 && left > 0.005 && left <= invoiced * 0.15 + 0.05;
}

/** Deposit paid or none, and the only money still open is retention. */
export function invoiceRetentionOnly(opts: {
  status?: string | null;
  paid: number;
  total: number;
  balance: number;
  depositAmount?: number | null;
  notes?: string | null;
}): boolean {
  const st = String(opts.status || "").toLowerCase();
  if (["paid", "void", "cancelled", "canceled"].includes(st)) return false;
  if (money(opts.balance) <= 0.005) return false;
  const deposit = money(opts.depositAmount);
  return remainingIsRetention(opts.paid, opts.total, opts.balance)
    || retentionHeld({
      balance: opts.balance,
      paid_total: opts.paid,
      total: opts.total,
      deposit_amount: deposit,
      deposit_paid: Math.min(money(opts.paid), deposit),
    }, opts.notes);
}

/** Date editors above the invoice sheet. Retention-only keeps Retention expected.
 *  A no-deposit invoice already has Due / Change, so Expected final payment stays off that screen. */
export function invoicePageDateControls(opts: {
  status?: string | null;
  paid: number;
  total: number;
  balance: number;
  depositAmount?: number | null;
  notes?: string | null;
}): { retentionOnly: boolean; showDueChange: boolean; showExpectedFinal: boolean } {
  const st = String(opts.status || "").toLowerCase();
  const closed = ["paid", "void", "cancelled"].includes(st);
  const retentionOnly = invoiceRetentionOnly(opts);
  const showDueChange = !(money(opts.depositAmount) > 0) && !closed && !retentionOnly;
  return {
    retentionOnly,
    showDueChange,
    showExpectedFinal: !retentionOnly && !showDueChange,
  };
}

export function shownRetentionDate(inv: {
  expected_retention_date?: string | null;
  expected_final_date?: string | null;
  due_date?: string | null;
  due_date_source?: string | null;
} | null | undefined): string | null {
  if (!inv) return null;
  if (inv.expected_retention_date) return String(inv.expected_retention_date).slice(0, 10);
  if (inv.expected_final_date) return String(inv.expected_final_date).slice(0, 10);
  if (inv.due_date_source === "manual" && inv.due_date) return String(inv.due_date).slice(0, 10);
  return null;
}

export function shownDepositDate(inv: { expected_deposit_date?: string | null } | null | undefined): string | null {
  return inv?.expected_deposit_date ? String(inv.expected_deposit_date).slice(0, 10) : null;
}

export function shownFinalDate(inv: {
  expected_final_date?: string | null;
  due_date?: string | null;
  due_date_source?: string | null;
} | null | undefined): string | null {
  if (!inv) return null;
  if (inv.expected_final_date) return String(inv.expected_final_date).slice(0, 10);
  if (inv.due_date_source === "manual" && inv.due_date) return String(inv.due_date).slice(0, 10);
  return inv.due_date ? String(inv.due_date).slice(0, 10) : null;
}

/** Home, invoice due chips, and expected-money panels all read these dates. */
export const EXPECTED_DATE_QUERY_KEYS = [
  ["invoice-due"],
  ["pay-expect"],
  ["pay-expect-invoice"],
  ["pay-expect-project"],
  ["pay-expect-defaults"],
  ["invoice-balance"],
  ["invoice-balance-extras"],
  ["admin-home-figures"],
] as const;

export async function saveExpectedPartDate(invoiceId: string, part: ExpectedDatePart, date: string): Promise<void> {
  const day = String(date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Pick a date");
  const { error } = await (supabase as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  }).rpc("set_invoice_expected_part_date", { p_invoice: invoiceId, p_part: part, p_date: day });
  if (error) {
    const missing = /set_invoice_expected_part_date|expected_retention_date|schema cache|PGRST202|PGRST204/i.test(error.message || "");
    throw new Error(missing
      ? "Expected retention dates are not on this database yet. Run the expected retention date migration."
      : (error.message || "Could not save that date"));
  }
}
