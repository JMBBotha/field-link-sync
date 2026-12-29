/** Admin void rules. The invoice number stays. Payments block void — use a credit note. */

const VOIDABLE = new Set(["draft", "sent", "overdue", "viewed"]);
const VOIDED = new Set(["void", "cancelled", "canceled"]);

export function invoiceIsVoid(status: string | null | undefined): boolean {
  return VOIDED.has(String(status || "").toLowerCase());
}

export function voidInvoiceBlockReason(input: {
  status?: string | null;
  amountPaid?: number | null;
  paymentCount?: number | null;
}): string | null {
  const status = String(input.status || "").toLowerCase();
  if (VOIDED.has(status)) return "This invoice is already void.";
  if ((Number(input.amountPaid) || 0) > 0.005 || (Number(input.paymentCount) || 0) > 0 || status === "paid" || status === "partially_paid" || status === "part_paid") {
    return "This invoice has payments. Use a credit note instead of voiding.";
  }
  if (!VOIDABLE.has(status)) return "Only draft and sent invoices with no payments can be voided.";
  return null;
}

export function canVoidInvoice(input: {
  isAdmin: boolean;
  companyWritable: boolean;
  status?: string | null;
  amountPaid?: number | null;
  paymentCount?: number | null;
}): boolean {
  return input.isAdmin && input.companyWritable && !voidInvoiceBlockReason(input);
}
