/**
 * Global Mandy actions for invoices, deposits, schedule and map navigation.
 * Same queries (and RLS) as the pages/buttons; money documents go through a
 * confirm card built in depositActions.ts.
 */
import { useMandyGo } from "@/lib/mandy/go";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/hooks/useRole";
import { useRegisterMandyActions } from "@/lib/mandy/registry";
import { fetchQuoteInvoice, ensureDepositInvoiceForQuote } from "@/lib/depositInvoice";
import { makeDepositHandlers, type DepositQuote } from "@/lib/mandy/depositActions";
import { resolveSpokenDate, sastToday } from "@/lib/mandy/dates";
import { fetchTodaysJobs, todayInJohannesburg } from "@/lib/todaysJobs";
import { getAssistantContext } from "@/stores/assistantContextStore";
import { makeMapHandlers } from "@/lib/mandy/mapStatus";
import type { MandyResult } from "@/lib/mandy/actions";
import { fmtRand } from "@/lib/mandy/actions";
import { makeWorkHandlers, makeParentHandlers } from "@/lib/mandy/workActions";
import { makeDayHandlers } from "@/lib/mandy/dayHandlers";
import { useIsParentOwner } from "@/hooks/useIsParentOwner";
import { recordInvoicePayment } from "@/lib/payments";
import { ensureQuoteReadyToSend } from "@/lib/quoteSend";
import { publicQuoteUrl } from "@/lib/publicAppUrl";
import { isRecencyRef } from "@/lib/mandy/recencyIntent";
import { latestClientQuery, latestInvoiceQuery, latestJobQuery } from "@/lib/mandy/latestInvoice";
import { openInvoiceInChat } from "@/lib/mandy/chatDocument";
import { invoicePickerLabel, quotePickerLabel, searchCompanyInvoices, searchCompanyQuotes, spokenDocQuery } from "@/lib/mandy/documentLookup";

const QUOTE_COLS = "id, quote_number, status, total, customer_name";

async function resolveQuote(quoteRef?: string) {
  const ref = (quoteRef || "").trim();
  if (!ref) {
    const id = getAssistantContext().open_quote_id;
    if (!id) return null;
    const { data } = await supabase.from("quotes").select(QUOTE_COLS).eq("id", id).maybeSingle();
    return (data as DepositQuote) || null;
  }
  let found: Awaited<ReturnType<typeof searchCompanyQuotes>> = [];
  try {
    found = await searchCompanyQuotes(supabase, ref, 8);
  } catch {
    return null;
  }
  const rows = found as unknown as DepositQuote[];
  if (!rows.length) return null;
  if (rows.length === 1) return rows[0];
  return { choices: rows.map((q) => ({ label: quotePickerLabel(q as unknown as Record<string, unknown>), quote_ref: q.quote_number || q.id })) };
}

const suburb = (addr?: string | null) => {
  const parts = (addr || "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || "";
};

export function useWorkflowMandyActions() {
  const navigate = useMandyGo();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { isFieldAgent, isAdmin, isDispatcher } = useRole();
  const fieldOnly = isFieldAgent && !isAdmin && !isDispatcher;

  const deposit = makeDepositHandlers({
    resolveQuote,
    fetchInvoice: fetchQuoteInvoice,
    depositPercent: async () => {
      // Same deterministic latest company setting the RPC uses (fallback 70%).
      const { data } = await (supabase.from("company_settings") as any)
        .select("default_deposit_percentage").order("updated_at", { ascending: false, nullsFirst: false }).order("id").limit(1).maybeSingle();
      const p = Number(data?.default_deposit_percentage) || 70;
      return p <= 0 || p > 100 ? 70 : p;
    },
    ensureDeposit: ensureDepositInvoiceForQuote,
    onCreated: (quoteId) => { void qc.invalidateQueries({ queryKey: ["accepted-work-invoice", quoteId] }); },
  });

  const day = makeDayHandlers({
    db: supabase, navigate, userId: user?.id, today: todayInJohannesburg, fmtRand,
    page: () => (typeof window !== "undefined" ? window.location.pathname : ""),
  });

  const work = makeWorkHandlers({
    db: supabase, navigate, userId: user?.id, today: todayInJohannesburg,
    openWindow: () => (typeof window !== "undefined" ? window.open("about:blank", "_blank") : null),
    publicQuoteUrl, ensureQuoteReadyToSend, fmtRand,
    recordPayment: (i) => recordInvoicePayment({ invoiceId: i.invoiceId, amount: i.amount, method: i.method as any, reference: i.reference }),
  });

  const isParent = useIsParentOwner();
  const parent = isParent ? makeParentHandlers({ db: supabase, fmtRand, navigate }) : {};

  useRegisterMandyActions({
    ...(work as Record<string, (a: Record<string, unknown>) => Promise<MandyResult>>),
    ...(day as Record<string, (a: Record<string, unknown>) => Promise<MandyResult>>),
    ...(parent as Record<string, (a: Record<string, unknown>) => Promise<MandyResult>>),
    open_last_invoice: async ({ sent }): Promise<MandyResult> => {
      const { data, error } = await latestInvoiceQuery({ sent: sent === true });
      if (error) return { ok: false, message: `Could not load invoices: ${error.message}` };
      if (!data?.length && sent === true) {
        const fallback = await latestInvoiceQuery();
        if (fallback.error) return { ok: false, message: `Could not load invoices: ${fallback.error.message}` };
        if (!fallback.data?.length) return { ok: false, message: "No invoices found." };
        return openInvoiceInChat({ id: fallback.data[0].id });
      }
      if (!data?.length) return { ok: false, message: "No invoices found." };
      return openInvoiceInChat({ id: data[0].id });
    },
    open_latest_invoice: async (): Promise<MandyResult> => {
      const { data, error } = await latestInvoiceQuery();
      if (error) return { ok: false, message: `Could not load invoices: ${error.message}` };
      if (!data?.length) return { ok: false, message: "No invoices found." };
      return openInvoiceInChat({ id: data[0].id });
    },
    open_invoice: async ({ ref, client, query, invoice_id, sent }): Promise<MandyResult> => {
      const open = async (inv: any): Promise<MandyResult> => openInvoiceInChat({ id: inv.id });
      const wantsLatest = !invoice_id && ((!ref && !client && !query) || isRecencyRef(ref) || isRecencyRef(client) || isRecencyRef(query));
      if (wantsLatest) {
        const { data, error } = await latestInvoiceQuery({ sent: sent === true || /\bsent\b/i.test(String(ref || client || query || "")) });
        if (error) return { ok: false, message: `Could not load invoices: ${error.message}` };
        if (!data?.length) return { ok: false, message: "No invoices found." };
        return open(data[0]);
      }
      if (invoice_id) {
        const { data, error } = await supabase.from("invoices").select("id, invoice_number, customer_name").eq("id", invoice_id).maybeSingle();
        if (error) return { ok: false, message: `Could not load invoices: ${error.message}` };
        if (!data) return { ok: false, message: "That invoice is no longer available." };
        return open(data);
      }
      const spoken = spokenDocQuery(query, ref, client);
      let data: any[] = [];
      try {
        data = await searchCompanyInvoices(supabase, spoken, 8);
      } catch (e: any) {
        return { ok: false, message: `Could not load invoices: ${e?.message || e}` };
      }
      if (!data?.length) return { ok: false, message: `No invoice matching “${spoken}”.` };
      if (data.length === 1) return open(data[0]);
      return {
        ok: true,
        message: "Several invoices match. Waiting for the user to tap one.",
        choices: data.map((i: any) => ({ label: invoicePickerLabel(i), action: "open_invoice", args: { invoice_id: i.id } })),
      };
    },
    open_last_job: async (): Promise<MandyResult> => {
      const { data, error } = await latestJobQuery();
      if (error) return { ok: false, message: `Could not load jobs: ${error.message}` };
      if (!data?.length) return { ok: false, message: "No jobs found." };
      const job = data[0];
      const route = fieldOnly ? `/field/jobs/${job.id}` : `/admin/jobs/${job.id}`;
      navigate(route);
      return { ok: true, message: `Opened ${job.title || "the last job"}.`, data: { job_id: job.id, route } };
    },
    open_last_client: async (): Promise<MandyResult> => {
      const { data, error } = await latestClientQuery();
      if (error) return { ok: false, message: `Could not load clients: ${error.message}` };
      if (!data?.length) return { ok: false, message: "No clients found." };
      const client = data[0];
      const name = String(client.name || client.company_name || "Client");
      navigate(`/admin/customers/${client.id}`);
      return { ok: true, message: `Opened ${name}.`, data: { client_id: client.id, name, route: `/admin/customers/${client.id}` } };
    },

    show_deposit_due: deposit.show_deposit_due,
    create_deposit_invoice: deposit.create_deposit_invoice,

    open_calendar_day: async ({ date }): Promise<MandyResult> => {
      const d = resolveSpokenDate(String(date || ""));
      if (!d) return { ok: false, message: `I couldn't work out the date “${date}”.` };
      navigate(fieldOnly ? `/field/schedule?date=${d}` : `/admin/schedule?date=${d}`);
      const label = new Date(`${d}T12:00:00Z`).toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" });
      return { ok: true, message: `Opened the calendar on ${label}.`, data: { date: d, route: fieldOnly ? `/field/schedule?date=${d}` : `/admin/schedule?date=${d}` } };
    },

    list_todays_jobs: async (): Promise<MandyResult> => {
      const today = todayInJohannesburg();
      // Shared definition (same source as dispatch), RLS-scoped; open jobs only.
      let rows: any[];
      try {
        rows = (await fetchTodaysJobs({ date: today, agentId: fieldOnly ? user?.id : undefined })).open;
      } catch (e: any) {
        return { ok: false, message: `Could not load today's jobs: ${e?.message || e}` };
      }
      navigate(fieldOnly ? `/field/schedule?date=${today}` : `/admin/schedule?date=${today}`);
      if (!rows.length) return { ok: true, message: "No jobs scheduled today.", data: { count: 0 } };
      const first = rows.slice(0, 3).map((r) => {
        const sub = suburb(r.customer_address);
        return `${String(r.start_time || "").slice(0, 5)} ${r.customer_name || "Job"}${sub ? `, ${sub}` : ""}`;
      });
      const more = rows.length > 3 ? ` The other ${rows.length - 3} are on screen.` : "";
      return { ok: true, message: `${rows.length} job${rows.length === 1 ? "" : "s"} today: ${first.join("; ")}.${more}`, data: { count: rows.length } };
    },

    ...(makeMapHandlers(navigate) as Record<string, (a: Record<string, unknown>) => Promise<MandyResult>>),
  });
}
