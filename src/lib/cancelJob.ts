import { supabase } from "@/integrations/supabase/client";

/** Cancel job reasons (Johan 15 Dec 2026: "There needs to be an option"). Ids match public.cancel_job. */
export const CANCEL_JOB_REASONS = [
  { id: "admin_call", label: "Admin call only" },
  { id: "serviced_elsewhere", label: "Serviced by someone else" },
  { id: "client_cancelled", label: "Client cancelled" },
  { id: "duplicate", label: "Duplicate" },
  { id: "other", label: "Other" },
] as const;

export type CancelJobReasonId = (typeof CANCEL_JOB_REASONS)[number]["id"];

export const isCancelledStatus = (s?: string | null) => ["cancelled", "canceled"].includes(String(s || "").toLowerCase());

/** Who sees Cancel job. The server (cancel_job) checks the same split again. */
export function canCancelJob(perms: { admin?: boolean; rep?: boolean; office?: boolean } | null | undefined, officeFallback = false): boolean {
  return !!(perms?.admin || perms?.office || perms?.rep || officeFallback);
}

/** Plain message for the paid-invoice block and other server refusals. */
export function cancelJobErrorMessage(message?: string | null): string {
  const m = String(message || "");
  if (/paid invoice/i.test(m)) return m.replace(/^.*?(This job has a paid invoice)/i, "$1");
  return m || "Couldn't cancel the job.";
}

export async function cancelJob(jobId: string, reason: CancelJobReasonId, note: string) {
  const { data, error } = await (supabase.rpc as any)("cancel_job", { p_job: jobId, p_reason: reason, p_note: note || null });
  if (error) throw new Error(cancelJobErrorMessage(error.message));
  return data;
}

export async function reopenCancelledJob(jobId: string) {
  const { data, error } = await (supabase.rpc as any)("reopen_cancelled_job", { p_job: jobId });
  if (error) throw new Error(error.message || "Couldn't reopen the job.");
  return data;
}

/** Query keys that list or count jobs, refreshed after a cancel or reopen. */
export const JOB_LIST_QUERY_KEYS = [
  "jobs", "job-detail", "jobs-calm", "jobs-calm-unassigned", "jobs-calm-booked", "jobs-calm-cancelled",
  "dispatch-cards", "jobs-dispatch", "attention-strip", "requests-inbox", "lead-inbox", "v8-cancelled",
  "role-home", "yard-home", "todays-jobs", "admin-home",
];
