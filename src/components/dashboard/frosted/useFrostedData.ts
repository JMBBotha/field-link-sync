import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { goalsFrom } from "@/lib/dashboardNumbers";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import type { DashPayment, DashQuote } from "@/lib/frostedDashboard";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const PAGE = 1000;

async function pages<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>, max = 10000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message || "Could not load the dashboard figures.");
    const rows = data || [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** 25 months back so a 12-month range still has the 12 months before it to compare with. */
function since(now = new Date()): string {
  const [y, m] = todayInJohannesburg(now).split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - 24, 1));
  return d.toISOString().slice(0, 10);
}

/**
 * Real rows for the v7 frosted dashboard: settled-payment history, quotes sent or accepted,
 * active jobs right now and the company's monthly revenue goal (company_settings.dashboard_goals.revenueGoal).
 * Read only. RLS decides what the signed-in person can see.
 */
export function useFrostedData() {
  const { companyId } = useUserCompanyId();
  const from = since();
  const money = useQuery({
    queryKey: ["v7-frosted-money", companyId, from],
    enabled: !!companyId,
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const [payments, quotes, active] = await Promise.all([
        pages<DashPayment>((a, b) => db.from("payments").select("amount, payment_date, status, gateway").eq("company_id", companyId).gte("payment_date", from).order("payment_date").range(a, b)),
        pages<DashQuote>((a, b) => db.from("quotes").select("id, status, total, sent_at, accepted_at, option_group_id").eq("company_id", companyId).is("archived_at", null).neq("status", "superseded").or(`sent_at.gte.${from},accepted_at.gte.${from}`).order("created_at").range(a, b)),
        db.from("jobs").select("id", { count: "exact", head: true }).eq("company_id", companyId).in("status", ["in_progress", "dispatched"]),
      ]);
      return { payments, quotes, activeJobs: typeof active?.count === "number" ? (active.count as number) : null };
    },
  });
  const goal = useRevenueGoal(companyId);
  return { companyId, money, goal };
}

/** The saved monthly revenue goal. set=false when the company never saved one (no silent default). */
export function useRevenueGoal(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["v7-revenue-goal", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await db.from("company_settings").select("id, dashboard_goals").eq("company_id", companyId)
        .order("is_primary", { ascending: false }).order("updated_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      const raw = (data?.dashboard_goals && typeof data.dashboard_goals === "object" ? data.dashboard_goals : {}) as Record<string, unknown>;
      const v = Number(raw.revenueGoal);
      const set = raw.revenueGoal != null && raw.revenueGoal !== "" && Number.isFinite(v) && v > 0;
      return { id: (data?.id as string | undefined) || null, raw, goal: set ? v : null };
    },
  });
}

/** Save the monthly revenue goal into company_settings.dashboard_goals, keeping the other goals and limits. */
export function useSaveRevenueGoal(companyId: string | null | undefined) {
  const qc = useQueryClient();
  return async (rowId: string | null, raw: Record<string, unknown>, value: number) => {
    if (!rowId) throw new Error("Company settings not found.");
    if (!(value > 0)) throw new Error("Enter a goal above zero.");
    const next = goalsFrom({ ...raw, revenueGoal: Math.round(value) });
    const { error } = await db.from("company_settings").update({ dashboard_goals: { ...raw, ...next } }).eq("id", rowId);
    if (error) throw new Error(error.message || "Could not save the goal.");
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["v7-revenue-goal", companyId] }),
      qc.invalidateQueries({ queryKey: ["dashboard-goals"] }),
    ]);
  };
}
