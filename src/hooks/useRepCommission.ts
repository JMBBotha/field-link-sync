import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useV8Role } from "@/components/v8/V8Sidebar";
import { useIsSalaried } from "@/hooks/usePayType";
import { attachPaymentTotals } from "@/lib/depositInvoice";
import { rollupCommission, type InvoiceLite, type ProfitLite, type QuoteLite } from "@/lib/repCommission";
import type { SalesTracker, TrackerRow } from "@/lib/salesTracker";

export function useRepCommission(selectedRepId?: string | null) {
  const { user } = useAuth();
  const { companyId } = useUserCompanyId();
  const role = useV8Role();
  const salary = useIsSalaried();
  const hide = role === "tech" || salary || !user?.id;

  const tracker = useQuery({
    queryKey: ["sales-tracker"],
    enabled: !hide,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("get_sales_tracker", {});
      if (error) throw error;
      return (data ?? null) as SalesTracker | null;
    },
  });

  const quotes = useQuery({
    queryKey: ["rep-commission-quotes", companyId, role, user?.id],
    enabled: !hide && !!companyId,
    staleTime: 30_000,
    queryFn: async () => {
      let q = supabase
        .from("quotes")
        .select("id, status, sales_engineer_id")
        .eq("company_id", companyId!)
        .in("status", ["sent", "viewed", "accepted"]);
      if (role === "sales" && user?.id) q = q.eq("sales_engineer_id", user.id);
      const { data, error } = await q.limit(1000);
      if (error) throw error;
      return (data ?? []) as QuoteLite[];
    },
  });

  const quoteIds = (quotes.data ?? []).map((q) => q.id);
  const invoices = useQuery({
    queryKey: ["rep-commission-invoices", quoteIds.join(",")],
    enabled: !hide && quoteIds.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoices")
        .select("id, quote_id, status, paid_date, grand_total")
        .in("quote_id", quoteIds)
        .not("status", "in", "(void,voided,cancelled)");
      if (error) throw error;
      const rows = (data ?? []) as Array<InvoiceLite & { id: string; grand_total: number | null }>;
      await attachPaymentTotals(rows);
      return rows;
    },
  });

  const profits = useQuery({
    queryKey: ["quote-profit-list", companyId ? [companyId] : []],
    enabled: !hide && !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const out: Record<string, ProfitLite> = {};
      const { data, error } = await (supabase.rpc as any)("get_company_quote_profit", { p_company_id: companyId });
      if (error) throw error;
      for (const r of (data || []) as ProfitLite[]) out[r.quote_id] = r;
      return out;
    },
  });

  const rollup = useMemo(() => {
    if (hide || !user?.id) {
      return { payable: 0, pending: 0, accepted: 0, quoted: 0, acceptedLabel: "0 / 0" };
    }
    return rollupCommission({
      viewer: { role, userId: user.id },
      selectedRepId,
      quotes: quotes.data ?? [],
      invoices: invoices.data ?? [],
      profits: profits.data ?? {},
      trackerRows: (tracker.data?.rows ?? []) as TrackerRow[],
    });
  }, [hide, user?.id, role, selectedRepId, quotes.data, invoices.data, profits.data, tracker.data]);

  return {
    hide,
    loading: !hide && (tracker.isLoading || quotes.isLoading || profits.isLoading),
    error: tracker.error || quotes.error || profits.error,
    rollup,
    tracker: tracker.data ?? null,
    isOwner: !!tracker.data?.is_owner,
  };
}
