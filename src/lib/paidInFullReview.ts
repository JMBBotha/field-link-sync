/** Paid-in-full lifecycle review. Payment never silently closes jobs, quotes, or house steps. */
import { invoiceStatusAfterPayment, sumSettled } from "@/lib/payments";

export const PAID_IN_FULL_PROMPT = "Paid in full — can all steps be marked done?";

export type PaidInFullAction = "review" | "not_yet" | "later";

export type ReviewJob = {
  id: string;
  company_id?: string | null;
  status?: string | null;
  title?: string | null;
  customer_id?: string | null;
  quote_id?: string | null;
  invoice_id?: string | null;
  scheduled_for?: string | null;
  job_type?: string | null;
};

export type ReviewHouseStep = {
  id?: string;
  house_id?: string;
  step_key: string;
  label?: string;
  done: boolean;
  paid?: boolean;
};

export type ReviewInvoice = {
  id: string;
  company_id?: string | null;
  status?: string | null;
  grand_total?: number | string | null;
  quote_id?: string | null;
  customer_id?: string | null;
  project_house_id?: string | null;
  invoice_number?: string | null;
};

export type ReviewQuote = {
  id: string;
  company_id?: string | null;
  status?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  quote_number?: string | null;
  project_house_id?: string | null;
};

export type OpenLifecycleStep = {
  key: string;
  kind: "no_job" | "job_open" | "house_step" | "unit_docs";
  label: string;
  evidence: string;
  jobId?: string | null;
  houseId?: string | null;
  stepKey?: string | null;
  suggestedJobId?: string | null;
};

export type PaidInFullContext = {
  companyId: string;
  invoice: ReviewInvoice;
  payments: Array<{ amount: number | string; status?: string | null; gateway?: string | null }>;
  quote?: ReviewQuote | null;
  jobs: ReviewJob[];
  unlinkedJobs?: ReviewJob[];
  houseSteps?: ReviewHouseStep[];
  unitDocsSatisfied?: boolean;
};

const OPEN_JOB = ["scheduled", "dispatched", "in_progress", "pending"];
const DONE_JOB = ["completed", "done", "installed", "complete"];

export function invoiceIsPaidInFull(inv: ReviewInvoice, payments: PaidInFullContext["payments"]): boolean {
  const settled = sumSettled(payments as any);
  return invoiceStatusAfterPayment(Number(inv.grand_total) || 0, settled, inv.status || "") === "paid"
    || String(inv.status || "").toLowerCase() === "paid";
}

function sameCompany<T extends { company_id?: string | null }>(rows: T[], companyId: string): T[] {
  return rows.filter((r) => !r.company_id || r.company_id === companyId);
}

function jobLinkedToInvoice(job: ReviewJob, inv: ReviewInvoice, quote?: ReviewQuote | null): boolean {
  if (job.invoice_id && job.invoice_id === inv.id) return true;
  if (inv.quote_id && job.quote_id === inv.quote_id) return true;
  if (quote?.id && job.quote_id === quote.id) return true;
  return false;
}

/** Match an unlinked job for the same customer by date or title. */
export function suggestUnlinkedJob(opts: {
  companyId: string;
  customerId?: string | null;
  titleHint?: string | null;
  scheduledFor?: string | null;
  jobs: ReviewJob[];
}): ReviewJob | null {
  const pool = sameCompany(opts.jobs, opts.companyId).filter((j) => {
    if (opts.customerId && j.customer_id && j.customer_id !== opts.customerId) return false;
    if (j.quote_id || j.invoice_id) return false;
    return OPEN_JOB.includes(String(j.status || "").toLowerCase()) || DONE_JOB.includes(String(j.status || "").toLowerCase());
  });
  if (!pool.length) return null;
  const hint = String(opts.titleHint || "").trim().toLowerCase();
  if (hint) {
    const titled = pool.find((j) => String(j.title || "").toLowerCase().includes(hint) || hint.includes(String(j.title || "").toLowerCase()));
    if (titled) return titled;
  }
  if (opts.scheduledFor) {
    const day = String(opts.scheduledFor).slice(0, 10);
    const dated = pool.find((j) => String(j.scheduled_for || "").slice(0, 10) === day);
    if (dated) return dated;
  }
  return pool[0] || null;
}

export function paidInFullOpenSteps(ctx: PaidInFullContext): OpenLifecycleStep[] {
  if (ctx.invoice.company_id && ctx.invoice.company_id !== ctx.companyId) return [];
  if (!invoiceIsPaidInFull(ctx.invoice, ctx.payments)) return [];

  const jobs = sameCompany(ctx.jobs, ctx.companyId).filter((j) => jobLinkedToInvoice(j, ctx.invoice, ctx.quote));
  const steps: OpenLifecycleStep[] = [];

  if (!jobs.length) {
    const suggested = suggestUnlinkedJob({
      companyId: ctx.companyId,
      customerId: ctx.invoice.customer_id || ctx.quote?.customer_id,
      titleHint: ctx.quote?.customer_name || ctx.quote?.quote_number || ctx.invoice.invoice_number,
      jobs: ctx.unlinkedJobs || ctx.jobs,
    });
    steps.push({
      key: "no_job",
      kind: "no_job",
      label: "No linked job",
      evidence: suggested
        ? `Paid in full, and ${suggested.title || "an unlinked job"} for this customer is not linked yet.`
        : "Paid in full, and this quote has no job row.",
      suggestedJobId: suggested?.id || null,
    });
  }

  for (const job of jobs) {
    const st = String(job.status || "").toLowerCase();
    if (OPEN_JOB.includes(st) || (!DONE_JOB.includes(st) && st !== "cancelled")) {
      const past = job.scheduled_for && new Date(job.scheduled_for) < new Date();
      steps.push({
        key: `job_open:${job.id}`,
        kind: "job_open",
        label: `Job still ${st || "open"}`,
        evidence: past
          ? `${job.title || "Job"} was scheduled for ${String(job.scheduled_for).slice(0, 10)} and is paid, but is still ${st}.`
          : `${job.title || "Job"} is still ${st}.`,
        jobId: job.id,
      });
    }
  }

  for (const hs of ctx.houseSteps || []) {
    if (hs.done) continue;
    steps.push({
      key: `house_step:${hs.step_key}`,
      kind: "house_step",
      label: hs.label || hs.step_key,
      evidence: `Project house step “${hs.label || hs.step_key}” is still open after payment.`,
      houseId: hs.house_id || ctx.invoice.project_house_id || ctx.quote?.project_house_id || null,
      stepKey: hs.step_key,
    });
  }

  if (ctx.unitDocsSatisfied === false) {
    steps.push({
      key: "unit_docs",
      kind: "unit_docs",
      label: "Unit documents",
      evidence: "No delivery note, supplier invoice, or warranty is on file for this job or house.",
      jobId: jobs[0]?.id || null,
      houseId: ctx.invoice.project_house_id || ctx.quote?.project_house_id || null,
    });
  }

  return steps;
}

export function shouldPromptPaidInFull(ctx: PaidInFullContext, snooze?: { dismissed?: boolean; snoozedUntil?: string | null } | null, now = new Date()): boolean {
  if (snooze?.dismissed) return false;
  if (snooze?.snoozedUntil && new Date(snooze.snoozedUntil) > now) return false;
  return paidInFullOpenSteps(ctx).length > 0;
}

/** Confirming a review step is always an explicit user action. This helper never mutates. */
export function reviewRequiresConfirm(): true {
  return true;
}
