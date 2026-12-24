/**
 * Field Rep Schedule v4 commission roll-up.
 * Amounts come only from existing Field Lynk commission figures:
 *   get_sales_tracker() for accepted quotes (pipeline / earned / paid_out)
 *   get_company_quote_profit() for per-quote commission, including sent/viewed quotes
 * Rate lives on companies.sales_commission_percent and is applied server-side
 * inside _earnings_for_quote. Missing rate or no rows → R 0. Never invent numbers.
 *
 * Label mapping for this preview (Johan to confirm before go-live):
 *   Payable (Deposit Paid) — accepted quotes whose deposit invoice is paid
 *   Pending (Quoted) — sent/viewed quotes, plus accepted quotes with no deposit paid yet
 * Live earn rule today is different: commission freezes as earned only when the job is fully paid.
 */
import type { TrackerRow } from "@/lib/salesTracker";

export type QuoteLite = {
  id: string;
  status: string | null;
  sales_engineer_id: string | null;
};

export type InvoiceLite = {
  quote_id: string | null;
  status: string | null;
  paid_date: string | null;
  amount_paid?: number | null;
};

export type ProfitLite = {
  quote_id: string;
  commission: number | null;
  rep_id: string | null;
};

export type CommissionViewer = {
  role: "admin" | "owner" | "sales" | "tech";
  userId: string;
};

export type CommissionRollup = {
  payable: number;
  pending: number;
  accepted: number;
  quoted: number;
  acceptedLabel: string;
};

const QUOTED = new Set(["sent", "viewed"]);
const ACCEPTED = "accepted";
const VOID = new Set(["void", "voided", "cancelled", "canceled"]);

const money = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Sales / field reps only ever see their own figures. Admin/owner may pick one rep or all. Techs see nothing. */
export function commissionScopeRepId(viewer: CommissionViewer, selectedRepId?: string | null): string | null | "none" {
  if (viewer.role === "tech") return "none";
  if (viewer.role === "sales") return viewer.userId;
  return selectedRepId || null;
}

export function depositPaid(invoices: InvoiceLite[]): boolean {
  return invoices.some((inv) => {
    const st = String(inv.status || "").toLowerCase();
    if (VOID.has(st)) return false;
    if (st === "paid" || st === "partially_paid") return true;
    if (inv.paid_date) return true;
    return money(inv.amount_paid) > 0;
  });
}

function inScope(repId: string | null | undefined, scope: string | null | "none"): boolean {
  if (scope === "none") return false;
  if (!scope) return true;
  return !!repId && repId === scope;
}

function commissionOf(
  quoteId: string,
  profits: Record<string, ProfitLite>,
  trackerByQuote: Map<string, TrackerRow>,
): number {
  const p = profits[quoteId];
  if (p && p.commission != null) return money(p.commission);
  const t = trackerByQuote.get(quoteId);
  if (t && t.commission != null) return money(t.commission);
  return 0;
}

/**
 * Roll up Payable / Pending / Accepted Quotes for the scoped rep.
 * quotes + invoices + profits are the live rows; trackerRows fill accepted amounts
 * when the profit list has not loaded a figure yet.
 */
export function rollupCommission(opts: {
  viewer: CommissionViewer;
  selectedRepId?: string | null;
  quotes: QuoteLite[];
  invoices: InvoiceLite[];
  profits: Record<string, ProfitLite>;
  trackerRows?: TrackerRow[];
}): CommissionRollup {
  const scope = commissionScopeRepId(opts.viewer, opts.selectedRepId);
  if (scope === "none") {
    return { payable: 0, pending: 0, accepted: 0, quoted: 0, acceptedLabel: "0 / 0" };
  }

  const trackerByQuote = new Map((opts.trackerRows ?? []).map((r) => [r.quote_id, r]));
  const invoicesByQuote = new Map<string, InvoiceLite[]>();
  for (const inv of opts.invoices) {
    if (!inv.quote_id) continue;
    const list = invoicesByQuote.get(inv.quote_id) ?? [];
    list.push(inv);
    invoicesByQuote.set(inv.quote_id, list);
  }

  let payable = 0;
  let pending = 0;
  let accepted = 0;
  let quoted = 0;

  for (const q of opts.quotes) {
    if (!inScope(q.sales_engineer_id, scope)) continue;
    const st = String(q.status || "").toLowerCase();
    const isAccepted = st === ACCEPTED;
    const isQuoted = QUOTED.has(st);
    if (!isAccepted && !isQuoted) continue;
    quoted += 1;
    if (isAccepted) accepted += 1;
    const amount = commissionOf(q.id, opts.profits, trackerByQuote);
    if (isAccepted && depositPaid(invoicesByQuote.get(q.id) ?? [])) payable += amount;
    else pending += amount;
  }

  // Tracker-only fallback: accepted quotes the quotes list did not return.
  if (opts.quotes.length === 0 && (opts.trackerRows?.length ?? 0) > 0) {
    for (const row of opts.trackerRows ?? []) {
      if (!inScope(row.rep_id, scope)) continue;
      quoted += 1;
      accepted += 1;
      const amount = money(row.commission);
      if (row.grp === "earned" || row.grp === "paid_out") payable += amount;
      else pending += amount;
    }
  }

  return {
    payable: r2(payable),
    pending: r2(pending),
    accepted,
    quoted,
    acceptedLabel: `${accepted} / ${quoted}`,
  };
}

/** Compact rand for the sidebar card: R 0 when empty, never a made-up figure. */
export function randOrZero(n: number | null | undefined): string {
  const v = money(n);
  const parts = v.toFixed(v % 1 === 0 ? 0 : 2).split(".");
  const whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return parts[1] ? `R ${whole},${parts[1]}` : `R ${whole}`;
}
