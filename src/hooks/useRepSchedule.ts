import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useV8Role } from "@/components/v8/V8Sidebar";
import { resolveLane } from "@/hooks/useLaneStaff";
import { toVisit, type ScheduleRep, type ScheduleVisit } from "@/lib/repSchedule";
import { addDaysIso } from "@/lib/repSchedule";

const SCHED = "id, lead_id, job_id, agent_id, scheduled_date, start_time, end_time, notes, leads(id, customer_name, customer_address, status, service_type, primary_intent, notes), jobs(status, job_type, title)";

export function useRepSchedule(weekStart: string) {
  const { user } = useAuth();
  const role = useV8Role();
  const weekEnd = addDaysIso(weekStart, 6);
  const salesOnly = role === "sales";

  const visits = useQuery({
    queryKey: ["rep-schedule", weekStart, user?.id, role],
    enabled: !!user?.id && role !== "tech",
    staleTime: 15_000,
    queryFn: async (): Promise<ScheduleVisit[]> => {
      let sq = supabase.from("job_schedules").select(SCHED).gte("scheduled_date", weekStart).lte("scheduled_date", weekEnd);
      if (salesOnly) sq = sq.eq("agent_id", user!.id);
      let lq = supabase
        .from("leads")
        .select("id, assigned_agent_id, scheduled_date, scheduled_time, status, customer_name, customer_address, service_type, primary_intent, notes")
        .not("assigned_agent_id", "is", null)
        .not("scheduled_date", "is", null)
        .is("deleted_at", null)
        .gte("scheduled_date", weekStart)
        .lte("scheduled_date", weekEnd);
      if (salesOnly) lq = lq.eq("assigned_agent_id", user!.id);
      const [s, l] = await Promise.all([sq, lq]);
      if (s.error) throw s.error;
      if (l.error) throw l.error;

      const out = new Map<string, ScheduleVisit>();
      const jobRowKey = new Set<string>();
      for (const row of (s.data ?? []) as any[]) {
        const status = row.job_id ? (row.jobs?.status ?? row.leads?.status) : row.leads?.status;
        if (["cancelled", "canceled", "resolved_before_visit"].includes(String(status || "").toLowerCase())) continue;
        if (row.job_id && row.lead_id) jobRowKey.add(`${row.lead_id}|${row.agent_id}|${row.scheduled_date}`);
        const key = row.job_id ? `job:${row.job_id}:${row.scheduled_date}` : `sched:${row.id}`;
        out.set(key, toVisit({
          key,
          scheduleId: row.id,
          leadId: row.lead_id,
          jobId: row.job_id,
          agentId: row.agent_id,
          date: row.scheduled_date,
          start: row.start_time,
          end: row.end_time,
          status,
          customerName: row.leads?.customer_name,
          address: row.leads?.customer_address,
          notes: row.notes ?? row.leads?.notes,
          jobType: row.jobs?.job_type,
          serviceType: row.leads?.service_type,
          primaryIntent: row.leads?.primary_intent,
        }));
      }
      for (const lead of (l.data ?? []) as any[]) {
        if (jobRowKey.has(`${lead.id}|${lead.assigned_agent_id}|${lead.scheduled_date}`)) continue;
        const key = `lead:${lead.id}`;
        if ([...out.values()].some((v) => v.leadId === lead.id && v.date === lead.scheduled_date && !v.jobId)) continue;
        if (["cancelled", "canceled", "resolved_before_visit"].includes(String(lead.status || "").toLowerCase())) continue;
        out.set(key, toVisit({
          key,
          leadId: lead.id,
          agentId: lead.assigned_agent_id,
          date: lead.scheduled_date,
          start: lead.scheduled_time,
          status: lead.status,
          customerName: lead.customer_name,
          address: lead.customer_address,
          notes: lead.notes,
          serviceType: lead.service_type,
          primaryIntent: lead.primary_intent,
        }));
      }
      return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    },
  });

  const reps = useQuery({
    queryKey: ["rep-schedule-staff", role, user?.id],
    enabled: !!user?.id && role !== "tech",
    staleTime: 60_000,
    queryFn: async (): Promise<ScheduleRep[]> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, dispatch_role, participant_type, dispatch_active, job_title")
        .eq("dispatch_active", true);
      if (error) throw error;
      const rows = (data ?? []) as any[];
      const mapped = rows.map((p) => {
        const lane = resolveLane(p);
        return {
          id: p.id as string,
          name: (p.full_name || "Unnamed").trim(),
          lane: lane === "sales" ? "sales" as const : lane === "service" ? "service" as const : null,
          title: (p.job_title || (lane === "sales" ? "Site Visit Rep" : lane === "service" ? "Technician" : "Staff")).trim(),
        };
      }).filter((r) => r.lane === "sales" || r.lane === "service");
      if (role === "sales") return mapped.filter((r) => r.id === user!.id);
      return mapped.sort((a, b) => a.name.localeCompare(b.name));
    },
  });

  return { visits, reps, weekEnd };
}
