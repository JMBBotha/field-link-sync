import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { CfData, ProfitData } from "@/lib/cashflow";
import { normalizeCf } from "@/lib/cashflow";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

/** Signed-in company id. Waits for auth so a pre-session RPC cannot cache a deny. */
export function useCallerCompanyId() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const company = useQuery({
    queryKey: ["caller-company-id", userId],
    enabled: !authLoading && !!userId,
    queryFn: async () => {
      const { data, error } = await db.rpc("caller_company_id");
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
  return {
    userId,
    companyId: company.data ?? null,
    loading: authLoading || (!!userId && company.isPending),
    error: company.error ?? null,
    missingCompany: company.isSuccess && !company.data,
    refetch: company.refetch,
  };
}

/** Owner + admin check for the caller's company (server-side rule _cf_ok). */
export function useCashflowAccess() {
  const company = useCallerCompanyId();
  const ok = useQuery({
    queryKey: ["cf-ok", company.userId, company.companyId],
    enabled: !!company.userId && !!company.companyId,
    queryFn: async () => {
      const { data, error } = await db.rpc("_cf_ok", { p_company: company.companyId });
      if (error) throw error;
      return !!data;
    },
  });
  const waitingOnCheck = !!company.companyId && ok.isPending;
  return {
    companyId: company.companyId,
    allowed: ok.data,
    loading: company.loading || waitingOnCheck,
    error: company.error || ok.error || null,
    missingCompany: company.missingCompany,
    refetch: () => { void company.refetch(); void ok.refetch(); },
  };
}

export function useCashflowData(companyId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["cashflow", companyId], enabled: !!companyId && enabled,
    queryFn: async () => {
      const [{ data, error }, s] = await Promise.all([
        db.rpc("cashflow_data", { p_company: companyId }),
        db.from("company_settings").select("default_deposit_percentage").eq("company_id", companyId).limit(1).maybeSingle(),
      ]);
      if (error) throw error;
      return { data: normalizeCf(data), depositPct: Number(s?.data?.default_deposit_percentage ?? 70) || 70 };
    },
  });
}

export function useJobProfit(companyId: string | null, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["job-profit", companyId, from, to], enabled: !!companyId && enabled,
    queryFn: async () => { const { data, error } = await db.rpc("job_profit", { p_company: companyId, p_from: from, p_to: to }); if (error) throw error; return data as ProfitData; },
  });
}
