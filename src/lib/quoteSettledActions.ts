import { isInvoicePaidInFull, type DepositInvoiceLike } from "@/components/shared/DepositPaymentChip";

const JOB_DONE = ["completed", "done", "installed", "complete"];

/** Same done check as invoiceMoney.finalInvoiceStep: status or completed_at. */
export function isInstallJobCompleted(job: { status?: string | null; completed_at?: string | null } | null | undefined): boolean {
  if (!job) return false;
  return JOB_DONE.includes(String(job.status || "").toLowerCase()) || !!job.completed_at;
}

/**
 * Prominent orange Full builder CTA on the quote page.
 * Hidden when the quote is accepted and the linked invoice is paid in full,
 * so a settled record does not lead with an edit action.
 */
export function quoteShowsProminentFullBuilder(input: {
  canEdit: boolean;
  quoteStatus?: string | null;
  invoice?: DepositInvoiceLike | null;
}): boolean {
  if (!input.canEdit) return false;
  const accepted = String(input.quoteStatus || "").toLowerCase() === "accepted";
  if (accepted && isInvoicePaidInFull(input.invoice)) return false;
  return true;
}
