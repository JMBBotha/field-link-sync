import { supabase } from "@/integrations/supabase/client";
import { hhmm } from "@/lib/schedulingDefaults";
import { jobStatusPatch } from "@/lib/jobTimes";
import type { ScheduleVisit } from "@/lib/repSchedule";

export async function saveVisitSchedule(opts: {
  visit: ScheduleVisit;
  date: string;
  start: string;
  end: string;
  agentId: string | null;
  notes: string | null;
}): Promise<void> {
  const start = hhmm(opts.start) || "08:00";
  const end = hhmm(opts.end) || start;
  const notes = opts.notes?.trim() || null;

  if (opts.visit.scheduleId) {
    const { error } = await supabase.from("job_schedules").update({
      scheduled_date: opts.date,
      start_time: start,
      end_time: end,
      agent_id: opts.agentId,
      notes,
    }).eq("id", opts.visit.scheduleId);
    if (error) throw error;
  } else if (opts.visit.leadId) {
    const { error } = await supabase.from("job_schedules").insert({
      lead_id: opts.visit.leadId,
      job_id: opts.visit.jobId,
      agent_id: opts.agentId,
      scheduled_date: opts.date,
      start_time: start,
      end_time: end,
      notes,
    } as any);
    if (error) throw error;
  }

  if (opts.visit.jobId) {
    const { error } = await supabase.from("jobs").update({
      scheduled_for: `${opts.date}T${start}:00+02:00`,
    } as any).eq("id", opts.visit.jobId);
    if (error) throw error;
  } else if (opts.visit.leadId) {
    const { data, error } = await supabase.from("leads").update({
      assigned_agent_id: opts.agentId,
      scheduled_date: opts.date,
      scheduled_time: start,
      notes,
    }).eq("id", opts.visit.leadId).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Not saved: you don't have permission to update this visit.");
  }
}

/** Start a visit. Jobs send { status } only so set_job_status_times owns the clock. */
export async function startVisit(visit: ScheduleVisit): Promise<void> {
  if (visit.jobId) {
    const { error } = await supabase.from("jobs").update(jobStatusPatch("in_progress") as any).eq("id", visit.jobId);
    if (error) throw error;
    return;
  }
  if (visit.leadId) {
    const { data, error } = await supabase.from("leads").update({ status: "in_progress" }).eq("id", visit.leadId).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Could not start this visit.");
  }
}
