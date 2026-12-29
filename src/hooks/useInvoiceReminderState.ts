import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { paymentReminderDecision, pickExpectedDate, type ReminderDecision } from "@/lib/paymentReminderDue";
import { retentionExpectedDate } from "@/lib/retentionAttention";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = supabase as any;

export type InvoiceReminderState = ReminderDecision & {
  sentChannel: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  customerName: string | null;
  invoiceNumber: string | null;
  pdfUrl: string | null;
};

/** Read-only: the dates and send details that decide whether a payment reminder is due. */
export function useInvoiceReminderState(invoiceId?: string | null, balance?: number | null) {
  return useQuery({
    queryKey: ["invoice-reminder-state", invoiceId, balance ?? null],
    enabled: !!invoiceId,
    queryFn: async (): Promise<InvoiceReminderState> => {
      const invoiceCols = "invoice_number, status, grand_total, deposit_amount, notes, due_date, due_date_source, due_date_manual, sent_at, sent_channel, final_sent_at, final_sent_channel, expected_final_date, expected_final_payment_date, customer_phone, customer_email, customer_name, pdf_url, customer_id";
      let invRead = await sb.from("invoices").select(`${invoiceCols}, expected_retention_date`).eq("id", invoiceId).maybeSingle();
      if (invRead.error && /expected_retention_date/i.test(`${invRead.error.message || ""} ${invRead.error.details || ""}`)) {
        invRead = await sb.from("invoices").select(invoiceCols).eq("id", invoiceId).maybeSingle();
      }
      const [{ data: pe }, retentionPe] = await Promise.all([
        sb.from("pay_expect_invoice").select("expected_on").eq("invoice_id", invoiceId).eq("part", "final").maybeSingle(),
        sb.from("pay_expect_invoice").select("expected_on").eq("invoice_id", invoiceId).eq("part", "retention").maybeSingle(),
      ]);
      const inv = invRead.data;
      let phone: string | null = inv?.customer_phone || null;
      if (!phone && inv?.customer_id) {
        const { data: c } = await sb.from("customers").select("phone, secondary_phone").eq("id", inv.customer_id).maybeSingle();
        phone = c?.phone || c?.secondary_phone || null;
      }
      const expectedDate = pickExpectedDate({
        payExpectFinal: pe?.expected_on, expectedFinalPaymentDate: inv?.expected_final_payment_date, expectedFinalDate: inv?.expected_final_date,
        dueDate: inv?.due_date, dueDateSource: inv?.due_date_source, dueDateManual: inv?.due_date_manual,
      });
      const total = Number(inv?.grand_total) || 0;
      const open = balance ?? total;
      const decision = paymentReminderDecision({
        status: inv?.status, balance: open, expectedDate, dueDate: inv?.due_date,
        sentAt: inv?.sent_at, finalSentAt: inv?.final_sent_at,
        paid: Math.max(0, total - open), total, depositAmount: inv?.deposit_amount, notes: inv?.notes,
        retentionDate: retentionExpectedDate(inv, retentionPe.data?.expected_on),
      });
      return {
        ...decision,
        sentChannel: inv?.final_sent_channel || inv?.sent_channel || null,
        customerPhone: phone,
        customerEmail: inv?.customer_email || null,
        customerName: inv?.customer_name || null,
        invoiceNumber: inv?.invoice_number || null,
        pdfUrl: inv?.pdf_url || null,
      };
    },
  });
}
