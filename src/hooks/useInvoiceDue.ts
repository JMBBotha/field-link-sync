import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useHeartbeatAudience } from "@/hooks/useSalesHeartbeat";
import { applyRetentionDueDates, summarizeDue, type DueRow, type RetentionDueHint } from "@/lib/invoiceDue";
import { invoiceRetentionOnly, shownRetentionDate } from "@/lib/expectedDateEdit";
import { invoiceBalance, paidByInvoice } from "@/lib/invoiceMoney";
import { todayInJohannesburg } from "@/lib/todaysJobs";

type InvoiceDueExtra = {
  id: string;
  status?: string | null;
  grand_total?: number | string | null;
  deposit_amount?: number | string | null;
  notes?: string | null;
  expected_retention_date?: string | null;
  expected_final_date?: string | null;
  due_date?: string | null;
  due_date_source?: string | null;
};

async function loadRetentionHints(ids: string[]): Promise<RetentionDueHint[]> {
  if (!ids.length) return [];
  const cols = "id, status, grand_total, deposit_amount, notes, expected_final_date, due_date, due_date_source";
  let inv = await (supabase as any).from("invoices").select(`${cols}, expected_retention_date`).in("id", ids);
  if (inv.error && /expected_retention_date/i.test(`${inv.error.message || ""} ${inv.error.details || ""}`)) {
    inv = await (supabase as any).from("invoices").select(cols).in("id", ids);
  }
  if (inv.error || !Array.isArray(inv.data)) return [];
  const invoices = inv.data as InvoiceDueExtra[];
  const pay = await (supabase as any).from("payments").select("invoice_id, amount, status").in("invoice_id", ids);
  const paid = paidByInvoice(pay.error ? [] : (pay.data || []));
  const expect = await (supabase as any).from("pay_expect_invoice").select("invoice_id, part, expected_on").in("invoice_id", ids).eq("part", "retention");
  const overrides = new Map<string, string>();
  if (!expect.error) {
    for (const row of (expect.data || []) as { invoice_id: string; expected_on?: string | null }[]) {
      const day = String(row.expected_on || "").slice(0, 10);
      if (day) overrides.set(row.invoice_id, day);
    }
  }
  return invoices.map((row) => {
    const paidAmt = paid.get(row.id) || 0;
    const total = Number(row.grand_total) || 0;
    const balance = invoiceBalance({ id: row.id, grand_total: row.grand_total, status: row.status }, paid);
    const retentionOnly = invoiceRetentionOnly({
      status: row.status,
      paid: paidAmt,
      total,
      balance,
      depositAmount: Number(row.deposit_amount) || 0,
      notes: row.notes,
    });
    const stored = shownRetentionDate(row);
    const retentionDue = overrides.get(row.id) || stored;
    return {
      invoiceId: row.id,
      retentionOpen: retentionOnly || !!row.expected_retention_date || overrides.has(row.id),
      retentionDue,
    };
  });
}

/** Open final invoices (company-scoped; sales reps see only their own) for the Invoices badge, Money due tile and due chips. */
export function useInvoiceDue() {
  const { canSee } = useHeartbeatAudience();
  const q = useQuery({
    queryKey: ["invoice-due"], enabled: canSee, refetchInterval: 120_000, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("invoice_due_summary");
      if (error) throw error;
      const rows = (data || []) as DueRow[];
      // Pencil-set expected final payment dates (due_date_source = manual) on waiting rows: read-only, shown as "Expected <date>".
      const ids = rows.filter((r) => r.waiting).map((r) => r.invoice_id);
      if (ids.length) {
        const { data: inv } = await (supabase as any).from("invoices").select("id, due_date, due_date_source").in("id", ids);
        const m = new Map(((inv || []) as any[]).filter((i) => i.due_date && i.due_date_source === "manual").map((i) => [i.id, i.due_date as string]));
        rows.forEach((r) => { if (m.has(r.invoice_id)) r.expected_at = m.get(r.invoice_id); });
      }
      try {
        const hints = await loadRetentionHints(rows.map((r) => r.invoice_id));
        return applyRetentionDueDates(rows, hints, todayInJohannesburg());
      } catch {
        return rows;
      }
    },
  });
  const rows = q.data || [];
  const summary = useMemo(() => summarizeDue(rows), [rows]);
  const byInvoice = useMemo(() => new Map(rows.map((r) => [r.invoice_id, r])), [rows]);
  return { rows, summary, byInvoice, canSee, loading: q.isLoading, refetch: q.refetch };
}
