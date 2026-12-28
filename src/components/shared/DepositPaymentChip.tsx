import { Badge } from "@/components/ui/badge";
import { formatRand } from "@/utils/formatRand";
import { cn } from "@/lib/utils";

/**
 * Shared deposit-payment chip language.
 * States (identical wording everywhere):
 *  - "Deposit due"       (amber)  — invoice exists, nothing allocated yet
 *  - "Partial · R…"      (amber)  — part-paid, R… is what is still outstanding
 *  - "Deposit paid"      (green)  — fully cleared: status 'paid', paid_date set, or remaining 0
 *  - "No deposit"        (muted)  — accepted work with no invoice row
 */

export interface DepositInvoiceLike {
  id?: string | null;
  status?: string | null;
  paid_date?: string | null;
  grand_total?: number | null;
  /** oneinv: deposit requested on a full-total invoice (null = whole invoice is the deposit). */
  deposit_amount?: number | null;
  amount_paid?: number | null;
  remaining?: number | null;
  chip_state?: DepositChipState | null;
}

export type DepositChipState = "due" | "partial" | "paid" | "none";

/** Remaining balance on the deposit invoice, when it can be derived. */
export function getDepositRemaining(invoice: DepositInvoiceLike | null | undefined): number | undefined {
  if (!invoice) return undefined;
  if (invoice.remaining !== null && invoice.remaining !== undefined) return Math.max(0, Number(invoice.remaining) || 0);
  if (invoice.amount_paid !== null && invoice.amount_paid !== undefined) {
    return Math.max(0, (Number(invoice.grand_total) || 0) - (Number(invoice.amount_paid) || 0));
  }
  return undefined;
}

/**
 * Fully cleared = invoice allocation only. Requires a KNOWN settled paid sum.
 * Never infer "Deposit paid" from status or paid_date when totals are unknown.
 */
export function isDepositCleared(invoice: DepositInvoiceLike | null | undefined): boolean {
  if (!invoice?.id) return false;
  const dep = Number(invoice.deposit_amount) || 0;
  if (dep > 0) { const paid = getDepositAmountPaid(invoice); return paid !== undefined && paid >= dep - 0.005; }
  const remaining = getDepositRemaining(invoice);
  if (remaining === undefined) return false;
  return remaining <= 0;
}

/**
 * Paid in full = remaining allocation is known and at most 0.005 (same tolerance as
 * balanceDue "Paid in full" / invoiceMoney.balance). Deposit-only clearance is not enough:
 * a paid deposit with a balance still due stays "Deposit paid", not paid in full.
 * Unknown totals never count as paid in full — status and paid_date are ignored.
 */
export function isInvoicePaidInFull(invoice: DepositInvoiceLike | null | undefined): boolean {
  if (!invoice?.id) return false;
  if (["void", "cancelled"].includes(String(invoice.status || "").toLowerCase())) return false;
  const remaining = getDepositRemaining(invoice);
  if (remaining === undefined) return false;
  return remaining <= 0.005;
}

/** Settled cash applied, when known. */
export function getDepositAmountPaid(invoice: DepositInvoiceLike | null | undefined): number | undefined {
  if (!invoice) return undefined;
  if (invoice.amount_paid !== null && invoice.amount_paid !== undefined) {
    return Math.max(0, Number(invoice.amount_paid) || 0);
  }
  if (invoice.remaining !== null && invoice.remaining !== undefined) {
    return Math.max(0, (Number(invoice.grand_total) || 0) - (Number(invoice.remaining) || 0));
  }
  return undefined;
}

export function getDepositChipState(
  invoice: DepositInvoiceLike | null | undefined,
  opts?: { accepted?: boolean },
): DepositChipState | null {
  if (!invoice?.id) return opts?.accepted ? "none" : null;
  if (["void", "cancelled"].includes(String(invoice.status || "").toLowerCase())) return null; // void owes nothing
  if (invoice.chip_state) return invoice.chip_state;
  // Allocation is the only source of truth. Status/paid_date never decide.
  const paid = getDepositAmountPaid(invoice);
  if (paid === undefined) return "due"; // totals unknown — never claim paid/partial
  const total = Number(invoice.grand_total) || 0;
  const remaining = getDepositRemaining(invoice) ?? Math.max(0, total - paid);
  const dep = Number(invoice.deposit_amount) || 0;
  if (dep > 0 && dep < total) return paid >= dep - 0.005 ? "paid" : paid > 0 ? "partial" : "due";
  if (total > 0 && remaining <= 0) return "paid";
  if (paid > 0 && remaining > 0) return "partial";
  return "due";
}

/**
 * Shared chip/pin wording:
 *  paid    → "Deposit paid"
 *  partial → "Partial · R 7 774,60 due"   (balance remaining)
 *  due     → "Deposit · R 9 774,60 due"   (full invoice total)
 *  none    → "No deposit"
 */
export function depositChipLabel(
  invoice: DepositInvoiceLike | null | undefined,
  opts?: { accepted?: boolean },
): string | null {
  const state = getDepositChipState(invoice, opts);
  if (!state) return null;
  if (state === "paid") return "Deposit paid";
  if (state === "none") return "No deposit";
  const total = Math.max(0, Number(invoice?.grand_total) || 0);
  const dep = Number(invoice?.deposit_amount) || 0;
  if (dep > 0 && dep < total) {
    const left = Math.max(0, Math.round((dep - (Number(invoice?.amount_paid) || 0)) * 100) / 100);
    return state === "partial" ? `Partial · ${formatRand(left)} deposit due` : `Deposit · ${formatRand(left)} due`;
  }
  const remaining = getDepositRemaining(invoice) ?? Math.max(0, total - (Number(invoice?.amount_paid) || 0));
  if (state === "partial") return `Partial · ${formatRand(remaining)} due`;
  return `Deposit · ${formatRand(remaining > 0 ? remaining : total)} due`;
}

interface DepositPaymentChipProps {
  invoice: DepositInvoiceLike | null | undefined;
  /** Pass true when the quote/work is accepted — renders the muted "No deposit" state when no invoice row exists. */
  accepted?: boolean;
  className?: string;
  hideAmount?: boolean;
}

const DepositPaymentChip = ({ invoice, accepted, className, hideAmount }: DepositPaymentChipProps) => {
  const state = getDepositChipState(invoice, { accepted });
  if (!state) return null;

  if (state === "paid") {
    return (
      <Badge
        className={cn(
          "rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 leading-5 border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
          className,
        )}
      >
        Deposit paid
      </Badge>
    );
  }

  if (state === "partial" || state === "due") {
    return (
      <Badge
        className={cn(
          "rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 leading-5 border border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300",
          className,
        )}
      >
        {hideAmount ? (state === "partial" ? "Part paid · balance due" : "Deposit due") : depositChipLabel(invoice, { accepted })}
      </Badge>
    );
  }

  return (
    <Badge variant="secondary" className={cn("rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 leading-5 border border-border bg-muted text-muted-foreground", className)}>
      No deposit
    </Badge>
  );
};

export default DepositPaymentChip;
