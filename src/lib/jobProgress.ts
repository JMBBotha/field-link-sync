/**
 * Job detail progress steps (design 07, 16 Dec 2026), derived from fields the job already has.
 * Only On site and Finished can be ticked here, through the existing status change (in_progress / completed).
 * Lead, Quoted, Booked and Invoiced are read-only: they are set by other flows (lead, quote, booking, invoicing).
 */
export type JobStepKey = "lead" | "quoted" | "booked" | "on_site" | "finished" | "invoiced";
export type JobStep = { key: JobStepKey; label: string; done: boolean; current: boolean; at: string | null; wired: boolean };

export interface JobProgressInput {
  status: string | null;
  lead_id?: string | null;
  quote_id?: string | null;
  scheduled_for?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  invoice?: { status?: string | null } | null;
}

const STARTED = new Set(["in_progress", "on_site", "completed"]);
const BOOKED = new Set(["scheduled", "dispatched", "en_route", "in_progress", "on_site", "completed"]);

export function jobSteps(j: JobProgressInput): JobStep[] {
  const s = String(j.status || "").toLowerCase();
  const invoiced = !!j.invoice && !["draft", "void", "cancelled"].includes(String(j.invoice.status || "").toLowerCase());
  const raw: Omit<JobStep, "current">[] = [
    { key: "lead", label: "Lead", done: true, at: j.created_at ?? null, wired: false },
    { key: "quoted", label: "Quoted", done: !!j.quote_id, at: null, wired: false },
    { key: "booked", label: "Booked", done: !!j.scheduled_for || BOOKED.has(s), at: j.scheduled_for ?? null, wired: false },
    { key: "on_site", label: "On site", done: STARTED.has(s), at: j.started_at ?? null, wired: true },
    { key: "finished", label: "Finished", done: s === "completed", at: j.completed_at ?? null, wired: true },
    { key: "invoiced", label: "Invoiced", done: invoiced, at: null, wired: false },
  ];
  // A job without a quote (service call) skips Quoted rather than showing it as missing.
  if (!j.quote_id) raw[1] = { ...raw[1], done: true, label: "Quoted", at: null };
  const firstOpen = raw.findIndex((r) => !r.done);
  return raw.map((r, i) => ({ ...r, current: i === firstOpen }));
}

export function jobProgress(steps: JobStep[]): { done: number; total: number; next: JobStep | null } {
  return { done: steps.filter((s) => s.done).length, total: steps.length, next: steps.find((s) => s.current) ?? null };
}

/** The one status change "Mark step done" may make, or null when the next step is read-only. */
export function markStepAction(steps: JobStep[], cancelled: boolean): "in_progress" | "completed" | null {
  if (cancelled) return null;
  const next = steps.find((s) => s.current);
  if (next?.key === "on_site") return "in_progress";
  if (next?.key === "finished") return "completed";
  return null;
}

export const NEXT_STEP_TEXT: Record<JobStepKey, string> = {
  lead: "Contact the client",
  quoted: "Send the quote",
  booked: "Book a date and a tech",
  on_site: "Tech arrives on site",
  finished: "Finish the job",
  invoiced: "Send the invoice",
};
