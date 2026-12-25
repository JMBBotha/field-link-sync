import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isoDate } from "@/lib/cashflow";
import { useCallerCompanyId } from "@/hooks/useCashflow";
import { HOUSE_EMBED } from "@/lib/invoiceHouse";
import { prevPeriod, vatPeriodFor, type CashHealthData, type CfSettings, type Commitment, type Overhead, type Receipt, type StockItem } from "@/lib/cashHealth";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;
const must = <T,>(r: { data: T; error: any }) => { if (r.error) throw r.error; return r.data; };

/** Feature flag: cf_settings.enabled for the caller's company (RLS: owner/management only, so others always see "off"). */
export function useCashHealthEnabled() {
  const company = useCallerCompanyId();
  const flag = useQuery({
    queryKey: ["cf-enabled", company.userId, company.companyId], enabled: !!company.companyId, staleTime: 300000,
    queryFn: async () => {
      const { data, error } = await db.from("cf_settings").select("enabled").eq("company_id", company.companyId).maybeSingle();
      if (error) throw error;
      return !!data?.enabled;
    },
  });
  return {
    companyId: company.companyId,
    enabled: !!flag.data,
    loading: company.loading || (!!company.companyId && flag.isPending),
    error: company.error || flag.error || null,
    refetch: () => { void company.refetch(); void flag.refetch(); },
  };
}

export type CashHealthActions = {
  saveBalance: (accountId: string, balance: number, asOf: string) => Promise<void>;
  addAccount: (label: string, ref: string) => Promise<void>;
  updateAccount: (id: string, patch: { label?: string; account_ref?: string | null; include?: boolean }) => Promise<void>;
  updateReceipt: (id: string, patch: Partial<Receipt>) => Promise<void>;
  addReceipt: (row: Partial<Receipt>) => Promise<void>;
  deleteReceipt: (id: string) => Promise<void>;
  updateCommitment: (id: string, patch: Partial<Commitment>) => Promise<void>;
  addCommitment: (row: Partial<Commitment>) => Promise<void>;
  deleteCommitment: (id: string) => Promise<void>;
  allocate: (commitmentId: string, stockItemId: string, qty: number) => Promise<void>;
  unallocate: (allocationId: string) => Promise<void>;
  stockTake: (rows: { id?: string; item: string; model_code?: string; qty: number; unit_cost_excl?: number; location?: string }[], clean: boolean) => Promise<void>;
  updateStock: (id: string, patch: Partial<StockItem>) => Promise<void>;
  saveOverhead: (row: Partial<Overhead>) => Promise<void>;
  deleteOverhead: (id: string) => Promise<void>;
  saveSettings: (patch: Partial<CfSettings>) => Promise<void>;
  resync: () => Promise<void>;
};

/** Keep the invoice-list Expected chip and the house date on the same day as Expected money in.
 *  Setting uses the audited due-date call, then the columns the cash-health sync actually reads.
 *  Clearing drops the manual date so the chip goes back to "on completion". */
async function shareExpectedFinal(invoiceId: string, date: string | null) {
  if (date) {
    const rpc = await db.rpc("set_invoice_due_date", { p_invoice: invoiceId, p_due: date, p_reason: "Expected money in" });
    if (rpc.error) throw rpc.error;
    const upd = await db.from("invoices").update({ expected_final_date: date, final_unscheduled: false, due_date_manual: true }).eq("id", invoiceId);
    if (upd.error) throw upd.error;
  } else {
    const upd = await db.from("invoices").update({
      due_date: null, due_date_source: null, due_date_manual: false, expected_final_date: null, final_unscheduled: true,
    }).eq("id", invoiceId);
    if (upd.error) throw upd.error;
  }
}

export function useCashHealth(companyId: string | null, enabled: boolean) {
  const qc = useQueryClient();
  const key = useMemo(() => ["cash-health", companyId], [companyId]);
  const synced = useRef(false);
  const q = useQuery({
    queryKey: key, enabled: !!companyId && enabled,
    queryFn: async (): Promise<CashHealthData> => {
      if (!synced.current) { synced.current = true; must(await db.rpc("cf_sync", { p_company: companyId })); }
      const eq = (t: string, sel = "*") => db.from(t).select(sel).eq("company_id", companyId);
      const settings = must(await eq("cf_settings").maybeSingle()) as CfSettings;
      const today = new Date();
      // Before go-live the forecast runs from forecast_start, so the VAT periods must too (else "previous" is the wrong period).
      const start = settings.forecast_start ? new Date(settings.forecast_start + "T00:00:00") : null;
      const cur = vatPeriodFor(settings, start && start > today ? start : today), prev = prevPeriod(settings, cur);
      const [receipts, commitments, stock, allocations, overheads, accounts, balances, invoices, vc, vp] = await Promise.all([
        eq("cf_receipts").order("expected_date", { ascending: true, nullsFirst: false }).order("ref").order("part"),
        eq("cf_commitments").order("project").order("created_at"),
        eq("cf_stock_items").eq("active", true).order("item"),
        eq("cf_stock_allocations"),
        eq("cf_overheads").order("sort").order("created_at"),
        eq("cf_bank_accounts").order("sort").order("created_at"),
        eq("cf_bank_balances").order("as_of", { ascending: false }).limit(200),
        eq("invoices", `id, invoice_number, customer_name, status, issue_date, tax_amount, grand_total, due_date, due_date_source, expected_final_date, final_unscheduled, ${HOUSE_EMBED}`).neq("status", "void"),
        db.rpc("cf_vat_actuals", { p_company: companyId, p_from: cur.start, p_to: isoDate(today) }),
        db.rpc("cf_vat_actuals", { p_company: companyId, p_from: prev.start, p_to: prev.end }),
      ]);
      const commitmentRows = must(commitments) as { job_id?: string | null }[];
      const jobIds = [...new Set(commitmentRows.map((row) => row.job_id).filter((id): id is string => !!id))].slice(0, 400);
      const [coverageRes, houseRes, jobRes] = await Promise.all([
        db.from("invoice_house_coverage").select("invoice_id, project_house_id").eq("company_id", companyId).limit(5000),
        db.from("project_houses").select("id, house_no, project_id, project:projects(name, code)").eq("company_id", companyId).limit(5000),
        jobIds.length ? db.from("jobs").select("id, title, address, customers(name)").in("id", jobIds) : Promise.resolve({ data: [], error: null }),
      ]);
      const houseById = new Map<string, { house_no?: string | null; project_id?: string | null; project?: { name?: string | null; code?: string | null } | { name?: string | null; code?: string | null }[] | null }>();
      if (!houseRes.error) {
        for (const row of (houseRes.data || []) as { id: string; house_no?: string | null; project_id?: string | null; project?: { name?: string | null; code?: string | null } | { name?: string | null; code?: string | null }[] | null }[]) {
          houseById.set(row.id, row);
        }
      }
      const coverage = coverageRes.error ? [] : ((coverageRes.data || []) as { invoice_id: string; project_house_id: string }[]).map((row) => {
        const house = houseById.get(row.project_house_id);
        const project = Array.isArray(house?.project) ? house?.project[0] : house?.project;
        return {
          invoice_id: row.invoice_id,
          project_house_id: row.project_house_id,
          house_no: house?.house_no ?? null,
          project_id: house?.project_id ?? null,
          project_name: project?.name ?? null,
          project_code: project?.code ?? null,
        };
      });
      const jobs = jobRes.error ? [] : ((jobRes.data || []) as { id: string; title?: string | null; address?: string | null; customers?: { name?: string | null } | { name?: string | null }[] | null }[]).map((row) => {
        const customer = Array.isArray(row.customers) ? row.customers[0] : row.customers;
        return { id: row.id, title: row.title ?? null, address: row.address ?? null, customer_name: customer?.name ?? null };
      });
      return {
        settings, receipts: must(receipts), commitments: commitmentRows as CashHealthData["commitments"], stock: must(stock), allocations: must(allocations), overheads: must(overheads),
        accounts: must(accounts), balances: must(balances), invoices: must(invoices), vat: { current: must(vc), previous: must(vp) },
        coverage, jobs,
      };
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const run = async (p: PromiseLike<{ error: any }>) => { const r = await p; if (r.error) throw r.error; await refresh(); };
  const actions: CashHealthActions = {
    saveBalance: (account_id, balance, as_of) => run(db.from("cf_bank_balances").insert({ company_id: companyId, account_id, balance, as_of })),
    addAccount: (label, account_ref) => run(db.from("cf_bank_accounts").insert({ company_id: companyId, label, account_ref, sort: 10 })),
    updateAccount: (id, patch) => run(db.from("cf_bank_accounts").update(patch).eq("id", id)),
    updateReceipt: async (id, patch) => {
      if (Object.prototype.hasOwnProperty.call(patch, "expected_date")) {
        const cur = must(await db.from("cf_receipts").select("invoice_id, part, source").eq("id", id).maybeSingle()) as { invoice_id: string | null; part: string; source: string } | null;
        if (cur?.invoice_id && cur.source === "field_lynk" && (cur.part === "final" || cur.part === "full")) {
          await shareExpectedFinal(cur.invoice_id, patch.expected_date ? String(patch.expected_date).slice(0, 10) : null);
        }
      }
      await run(db.from("cf_receipts").update(patch).eq("id", id));
    },
    addReceipt: (row) => run(db.from("cf_receipts").insert({ ...row, company_id: companyId, source: "manual" })),
    deleteReceipt: (id) => run(db.from("cf_receipts").delete().eq("id", id).eq("source", "manual")),
    updateCommitment: (id, patch) => run(db.from("cf_commitments").update(patch).eq("id", id)),
    addCommitment: (row) => run(db.from("cf_commitments").insert({ ...row, company_id: companyId })),
    deleteCommitment: (id) => run(db.from("cf_commitments").delete().eq("id", id).is("source_key", null)),
    allocate: (p_commitment, p_stock_item, p_qty) => run(db.rpc("cf_allocate_stock", { p_commitment, p_stock_item, p_qty })),
    unallocate: (p_allocation) => run(db.rpc("cf_unallocate_stock", { p_allocation })),
    stockTake: (rows, clean) => run(db.rpc("cf_stock_take", { p_company: companyId, p_rows: rows, p_clean: clean })),
    updateStock: (id, patch) => run(db.from("cf_stock_items").update(patch).eq("id", id)),
    saveOverhead: ({ id, ...row }) => run(id ? db.from("cf_overheads").update(row).eq("id", id) : db.from("cf_overheads").insert({ ...row, company_id: companyId })),
    deleteOverhead: (id) => run(db.from("cf_overheads").delete().eq("id", id)),
    saveSettings: ({ enabled: _e, company_id: _c, ...patch }) => run(db.from("cf_settings").update(patch).eq("company_id", companyId)),
    resync: async () => { must(await db.rpc("cf_sync", { p_company: companyId })); await refresh(); },
  };
  useEffect(() => { synced.current = false; }, [companyId]);
  return { ...q, actions };
}
