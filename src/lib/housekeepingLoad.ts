/** Load housekeeping inputs for the active company only. */
import { supabase } from "@/integrations/supabase/client";
import { buildHousekeepingSummary, snapshotTrend, type HousekeepingSummary } from "@/lib/housekeeping";

const sb = supabase as any;

export async function loadHousekeeping(companyId: string): Promise<{ summary: HousekeepingSummary; trend: { date: string; total: number }[] }> {
  const empty = buildHousekeepingSummary({
    companyId, quotes: [], jobs: [], invoices: [], payments: [], docs: [], links: [], lines: [], intakes: [],
    houses: [], steps: [], exceptions: [], bankLines: [],
  });
  if (!companyId) return { summary: empty, trend: [] };

  const rpc = await sb.rpc("admin_housekeeping_summary");
  const [
    quotes, jobs, invoices, payments, docs, links, lines, intakes, houses, steps, exceptions, bank, snaps,
  ] = await Promise.all([
    sb.from("quotes").select("id, company_id, status, customer_name, quote_number, total, archived_at").eq("company_id", companyId),
    sb.from("jobs").select("id, company_id, status, title, quote_id, invoice_id, scheduled_for, completed_at").eq("company_id", companyId),
    sb.from("invoices").select("id, company_id, status, grand_total, quote_id, invoice_number, created_at, archived_at, project_house_id, deposit_amount, notes, expected_retention_date, expected_final_date, due_date, due_date_source").eq("company_id", companyId),
    sb.from("payments").select("invoice_id, amount, status, company_id").eq("company_id", companyId),
    sb.from("supplier_job_documents").select("id, company_id, supplier_id, supplier_name, doc_type, doc_number, po_number, doc_date, storage_path, file_name").eq("company_id", companyId),
    sb.from("supplier_job_document_links").select("document_id, company_id, job_id, customer_id, quote_id, status").eq("company_id", companyId),
    sb.from("supplier_job_document_lines").select("document_id, company_id, job_id, model_number, serial_number, description").eq("company_id", companyId),
    sb.from("stock_intakes").select("company_id, supplier_document_id, job_id, project_house_id").eq("company_id", companyId),
    sb.from("project_houses").select("id, company_id, house_no, project_id").eq("company_id", companyId),
    sb.from("project_house_steps").select("house_id, company_id, step_key, done, paid").eq("company_id", companyId),
    sb.from("step_doc_exceptions").select("id, company_id, reason, resolved_at, job_id, project_house_id").eq("company_id", companyId),
    sb.from("bank_lines").select("id, company_id, status, amount, description, txn_date").eq("company_id", companyId),
    sb.from("housekeeping_snapshots").select("company_id, snapshot_date, total_open").eq("company_id", companyId).order("snapshot_date", { ascending: true }),
  ]);

  const extraLinks = await sb.from("supplier_job_document_links").select("document_id, company_id, job_id, project_house_id, customer_id, quote_id, status").eq("company_id", companyId);
  const extraDocs = await sb.from("supplier_job_documents").select("id, paired_document_id").eq("company_id", companyId);
  const extraLines = await sb.from("supplier_job_document_lines").select("document_id, stock_item_id").eq("company_id", companyId);
  const pairBy = new Map((extraDocs.error ? [] : extraDocs.data || []).map((r: any) => [r.id, r.paired_document_id]));
  const stockBy = new Map((extraLines.error ? [] : extraLines.data || []).map((r: any) => [r.document_id, r.stock_item_id]));

  const summary = buildHousekeepingSummary({
    companyId,
    quotes: quotes.data || [],
    jobs: jobs.data || [],
    invoices: invoices.data || [],
    payments: payments.error ? [] : (payments.data || []),
    docs: (docs.data || []).map((d: any) => ({ ...d, paired_document_id: pairBy.get(d.id) ?? null })),
    links: extraLinks.error ? (links.data || []) : (extraLinks.data || []),
    lines: (lines.data || []).map((l: any) => ({ ...l, stock_item_id: stockBy.get(l.document_id) ?? l.stock_item_id ?? null })),
    intakes: intakes.error ? [] : (intakes.data || []),
    houses: houses.data || [],
    steps: steps.data || [],
    exceptions: exceptions.error ? [] : (exceptions.data || []),
    bankLines: bank.error ? [] : (bank.data || []),
  });

  if (!snaps.error) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
    await sb.from("housekeeping_snapshots").upsert({
      company_id: companyId, snapshot_date: today, total_open: summary.totalOpen, counts: { total: summary.totalOpen },
    }, { onConflict: "company_id,snapshot_date" });
    await sb.rpc("admin_housekeeping_snapshot");
  }

  const trendRows = snaps.error ? [] : (snaps.data || []);
  const trend = snapshotTrend(trendRows, companyId);
  if (!trend.length) trend.push({ date: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }), total: summary.totalOpen });
  void rpc;
  return { summary, trend };
}
