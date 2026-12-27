import { sumSettled } from "@/lib/payments";
import { invoiceRetentionOnly } from "@/lib/expectedDateEdit";
// Shared invoice money maths (paid via sumSettled, same as moneySummary.invoiceMoney). Mirrors DB public._pf_amount_due:
// balance = max(0, grand_total - sum(payments with status paid/succeeded/completed)).
export const PAID_PAYMENT_STATUSES = ["paid", "succeeded", "completed"];
const CLOSED = ["draft", "void", "cancelled", "archived"];

export type MoneyInvoice = { id: string; status?: string | null; grand_total?: number | string | null; archived_at?: string | null };
export type MoneyPayment = { invoice_id: string; amount: number | string | null; status?: string | null };

export function paidByInvoice(payments: MoneyPayment[]): Map<string, number> {
  const by = new Map<string, MoneyPayment[]>();
  for (const p of payments || []) by.set(p.invoice_id, [...(by.get(p.invoice_id) || []), p]);
  return new Map([...by].map(([k, v]) => [k, sumSettled(v as any)]));
}

export function invoiceBalance(inv: MoneyInvoice, paid: Map<string, number>): number {
  return Math.max(0, Math.round(((Number(inv.grand_total) || 0) - (paid.get(inv.id) || 0)) * 100) / 100);
}

/** Summary used by client header + Invoices & Payments chips. Paid counts partial payments. */
/** effDue: due dates from rpc invoice_due_summary (Johan 31 Oct: balance due ON COMPLETION; waiting = never overdue). */
export function summarizeInvoices(invoices: MoneyInvoice[], payments: MoneyPayment[], now = new Date(), effDue?: Map<string, { due?: string | null; waiting?: boolean }>) {
  const paid = paidByInvoice(payments);
  const s = { draft: 0, sent: 0, paid: 0, overdue: 0, outstanding: 0, paidValue: 0, paidInvoices: 0 };
  for (const inv of invoices as any[]) {
    if (inv.archived_at) continue;
    const st = (inv.status || "draft").toLowerCase();
    const got = paid.get(inv.id) || 0;
    if (got > 0 && st !== "void" && st !== "cancelled") { s.paidValue += got; s.paidInvoices++; }
    if (st === "draft") { s.draft++; continue; }
    if (CLOSED.includes(st)) continue;
    const bal = st === "paid" ? 0 : invoiceBalance(inv, paid);
    if (st === "paid" || bal === 0) { s.paid++; continue; }
    s.outstanding += bal;
    const eff = effDue?.get(inv.id);
    const due = eff ? (eff.waiting ? null : eff.due) : inv.due_date;
    if (due && new Date(due) < now) s.overdue++; else s.sent++;
  }
  s.outstanding = Math.round(s.outstanding * 100) / 100;
  s.paidValue = Math.round(s.paidValue * 100) / 100;
  return s;
}

const JOB_DONE = ["completed", "done", "installed", "complete"];
export type FinalStepJob = { id?: string; status?: string | null; completed_at?: string | null; invoice_id?: string | null; quote_id?: string | null; project_house_id?: string | null };
export type FinalStep = { invoiceId: string; invoiceNumber?: string | null; balance: number; kind: "send_draft" | "send_balance" | "waiting_retention"; jobDone?: boolean; sentLabel?: string | null };

function invoiceHouseId(inv: { project_house_id?: string | null; project_house?: { id?: string | null } | null }): string | null {
  return inv.project_house_id || inv.project_house?.id || null;
}

function jobHasInvoiceScope(job: FinalStepJob): boolean {
  return !!(job.invoice_id || job.quote_id || job.project_house_id);
}

/** True when the invoice is the job's own invoice, quote, or project house. */
export function invoiceBelongsToJob(inv: { id?: string; quote_id?: string | null; project_house_id?: string | null; project_house?: { id?: string | null } | null }, job: FinalStepJob): boolean {
  if (job.invoice_id && inv.id === job.invoice_id) return true;
  if (job.quote_id && inv.quote_id && inv.quote_id === job.quote_id) return true;
  const house = invoiceHouseId(inv);
  if (job.project_house_id && house && house === job.project_house_id) return true;
  return false;
}

function invoiceIsRetentionOnly(inv: any, paid: Map<string, number>): boolean {
  const paidAmt = paid.get(inv.id) || 0;
  const total = Number(inv.grand_total) || 0;
  return invoiceRetentionOnly({
    status: inv.status,
    paid: paidAmt,
    total,
    balance: invoiceBalance(inv, paid),
    depositAmount: inv.deposit_amount,
    notes: inv.notes,
  });
}

function jobDone(job: FinalStepJob): boolean {
  return JOB_DONE.includes((job.status || "").toLowerCase()) || !!job.completed_at;
}

/** Next step for one already-scoped invoice list. Retention-only never becomes Send final invoice. */
function finalInvoiceStepForLive(live: any[], paid: Map<string, number>, jobs: FinalStepJob[]): FinalStep | null {
  const done = (jobs || []).filter(jobDone);
  // Johan 19:39: final invoice is "ready" once the deposit is paid and a balance is open, even if the job is not marked done yet.
  const depositPaid = live.some((i) => (paid.get(i.id) || 0) > 0);
  if (!depositPaid) return null;
  const sendable = live.filter((i) => !invoiceIsRetentionOnly(i, paid));
  const draft = sendable.find((i) => (i.status || "draft").toLowerCase() === "draft" && !i.sent_at && (Number(i.grand_total) || 0) > 0);
  if (draft) return { invoiceId: draft.id, invoiceNumber: draft.invoice_number, balance: invoiceBalance(draft, paid), kind: "send_draft", jobDone: done.length > 0 };
  const open = sendable
    .filter((i) => (paid.get(i.id) || 0) > 0 && invoiceBalance(i, paid) > 0)
    .sort((a, b) => (done.some((j) => j.invoice_id === b.id) ? 1 : 0) - (done.some((j) => j.invoice_id === a.id) ? 1 : 0))[0];
  if (open) return { invoiceId: open.id, invoiceNumber: open.invoice_number, balance: invoiceBalance(open, paid), kind: "send_balance", jobDone: done.length > 0, sentLabel: finalSentLabel(open) };
  const held = live.find((i) => invoiceIsRetentionOnly(i, paid));
  if (held && done.length > 0) {
    return { invoiceId: held.id, invoiceNumber: held.invoice_number, balance: invoiceBalance(held, paid), kind: "waiting_retention", jobDone: true };
  }
  return null;
}

/**
 * Next step "Send final invoice" (Johan 30 Oct): deposit paid + job completed/installed.
 * Prefers an unsent draft balance invoice; otherwise the deposit invoice whose balance is still open.
 * When jobs carry invoice/quote/house ids, only those invoices are considered, so another house's draft cannot hijack the card.
 * A completed job whose remaining balance is retention returns waiting_retention instead of Send final invoice.
 */
export function finalInvoiceStep(invoices: any[], payments: MoneyPayment[], jobs: FinalStepJob[]): FinalStep | null {
  const paid = paidByInvoice(payments);
  const live = (invoices || []).filter((i) => !i.archived_at && !["void", "cancelled"].includes((i.status || "").toLowerCase()));
  const scopedJobs = (jobs || []).filter(jobHasInvoiceScope);
  if (scopedJobs.length === 0) return finalInvoiceStepForLive(live, paid, jobs || []);
  const steps = scopedJobs
    .map((job) => finalInvoiceStepForLive(live.filter((inv) => invoiceBelongsToJob(inv, job)), paid, [job]))
    .filter((s): s is FinalStep => !!s);
  return steps.find((s) => s.kind !== "waiting_retention") || steps.find((s) => s.kind === "waiting_retention") || null;
}

/** "Final invoice sent 30 Oct 19:52 via WhatsApp" (SAST), or null. */
export function finalSentLabel(inv: { final_sent_at?: string | null; final_sent_channel?: string | null }): string | null {
  if (!inv?.final_sent_at) return null;
  const d = new Date(inv.final_sent_at);
  const when = d.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const ch = ({ whatsapp: "WhatsApp", email: "email", handed_over: "hand-over", other: "other" } as Record<string, string>)[inv.final_sent_channel || "other"] || "other";
  return `Final invoice sent ${when} via ${ch}`;
}

/** wa.me link for the final balance (synchronous so the tap opens WhatsApp on iPhone). */
export function finalInvoiceWhatsAppUrl(inv: { invoice_number?: string | null; customer_name?: string | null; customer_phone?: string | null; due_date?: string | null; pdf_url?: string | null }, balance: number): string | null {
  let phone = (inv?.customer_phone || "").replace(/\D/g, "");
  if (!phone) return null;
  if (phone.startsWith("0")) phone = "27" + phone.slice(1);
  const amt = "R " + balance.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const msg = `Hi ${inv.customer_name || ""},\n\nThank you, your deposit was received. Please find your final invoice:\n\n📋 ${inv.invoice_number || ""}\n💰 Balance due: ${amt}${inv.due_date ? `\n📅 Due: ${inv.due_date}` : ""}${inv.pdf_url ? `\n\nView PDF: ${inv.pdf_url}` : ""}\n\nThank you for your business! 🙏`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}
