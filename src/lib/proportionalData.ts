/**
 * Data-driven proportional bars. Every percent comes from a real record field.
 * Never invent a fill: missing totals stay at 0, and values over 100 clamp.
 */
import { toMinutes } from "@/lib/schedulingDefaults";
import { stepIndex, JOB_STEPS } from "@/lib/jobCards";

/** Standard office workday used for Schedule slot length (08:00–16:00). */
export const WORKDAY_MINUTES = 480;

export const QUOTE_STAGE_TOTAL = 4;
export const QUOTE_STAGE_LABELS = ["Draft", "Sent", "Viewed", "Accepted", "Converted"] as const;

export type CardAccent = "active" | "urgent" | null;

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function visitDurationMinutes(start: string | null | undefined, end: string | null | undefined): number {
  if (!start || !end) return 0;
  return Math.max(0, toMinutes(end) - toMinutes(start));
}

export function formatDurationMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h && rem) return `${h} h ${rem} min`;
  if (h) return `${h} h`;
  return `${rem} min`;
}

/** Visit length as a share of a standard workday, clamped 0–100. */
export function scheduleDurationProgress(
  start: string | null | undefined,
  end: string | null | undefined,
  workdayMinutes = WORKDAY_MINUTES,
): { minutes: number; percent: number; label: string; ariaLabel: string } {
  const minutes = visitDurationMinutes(start, end);
  const day = workdayMinutes > 0 ? workdayMinutes : WORKDAY_MINUTES;
  const percent = clampPercent((minutes / day) * 100);
  const label = formatDurationMinutes(minutes);
  return {
    minutes,
    percent,
    label,
    ariaLabel: `${label} of a ${formatDurationMinutes(day)} workday`,
  };
}

/** Job completion from real step counts already derived from job status. */
export function jobCompletionProgress(
  stepsDone: number,
  stepsTotal: number,
): { done: number; total: number; percent: number; label: string; ariaLabel: string } {
  const total = Math.max(0, Math.round(Number(stepsTotal) || 0));
  const rawDone = Math.max(0, Math.round(Number(stepsDone) || 0));
  if (total <= 0) {
    return { done: 0, total: 0, percent: 0, label: "0 of 0 steps", ariaLabel: "Job progress unavailable" };
  }
  const done = Math.min(rawDone, total);
  const percent = clampPercent((done / total) * 100);
  return {
    done,
    total,
    percent,
    label: `${done} of ${total} steps`,
    ariaLabel: `${done} of ${total} job steps done`,
  };
}

/** Fallback when a job card only has a status string. */
export function jobStatusProgress(status: string | null | undefined) {
  const done = Math.min(stepIndex(status), JOB_STEPS.length);
  return jobCompletionProgress(done, JOB_STEPS.length);
}

export type QuoteStageInput = {
  status?: string | null;
  sent_at?: string | null;
  viewed_at?: string | null;
  accepted_at?: string | null;
  variation_job_id?: string | null;
  invoice_status?: string | null;
  deposit_paid?: boolean | null;
};

const QUOTE_LOST = new Set(["declined", "rejected", "lost", "expired", "superseded", "cancelled", "canceled"]);
const QUOTE_CONVERTED = new Set(["invoiced", "converted", "paid", "won", "completed"]);
const DEPOSIT_PAID = new Set(["paid", "partially_paid", "part_paid"]);

/** Quote stage from status timestamps already stored on the quote row. */
export function quoteStageProgress(q: QuoteStageInput): {
  done: number;
  total: number;
  percent: number;
  label: string;
  ariaLabel: string;
} {
  const status = String(q.status || "draft").toLowerCase();
  let done = 0;
  if (status === "sent" || status === "viewed" || status === "accepted" || q.sent_at) done = Math.max(done, 1);
  if (status === "viewed" || q.viewed_at) done = Math.max(done, 2);
  if (status === "accepted" || q.accepted_at) done = Math.max(done, 3);
  const converted =
    QUOTE_CONVERTED.has(status) ||
    !!q.variation_job_id ||
    q.deposit_paid === true ||
    DEPOSIT_PAID.has(String(q.invoice_status || "").toLowerCase());
  if (converted) done = QUOTE_STAGE_TOTAL;
  if (status === "draft" && !q.sent_at && !q.viewed_at && !q.accepted_at && !converted) done = 0;
  if (QUOTE_LOST.has(status) && !converted) {
    // Keep the last real stage the quote reached; lost quotes do not jump to converted.
    done = Math.min(done, 3);
  }
  const percent = clampPercent((done / QUOTE_STAGE_TOTAL) * 100);
  const label = QUOTE_STAGE_LABELS[done] || "Draft";
  return {
    done,
    total: QUOTE_STAGE_TOTAL,
    percent,
    label,
    ariaLabel: `Quote stage ${label}, ${Math.round(percent)} percent`,
  };
}

/** Invoice payment share: paid / total. total <= 0 stays at 0%. Over-payment clamps at 100%. */
export function invoicePaymentProgress(
  paid: number,
  total: number,
): { paid: number; total: number; percent: number; label: string; ariaLabel: string } {
  const p = Number.isFinite(Number(paid)) ? Number(paid) : 0;
  const t = Number.isFinite(Number(total)) ? Number(total) : 0;
  if (t <= 0) {
    return { paid: p, total: t, percent: 0, label: "0% paid", ariaLabel: "Invoice total is zero, payment progress unavailable" };
  }
  const percent = clampPercent((Math.max(0, p) / t) * 100);
  const rounded = Math.round(percent);
  return {
    paid: p,
    total: t,
    percent,
    label: `${rounded}% paid`,
    ariaLabel: `${rounded} percent paid`,
  };
}

/** One accent drop: urgent wins, then selected / in-progress. Resting cards stay unmarked. */
export function cardAccent(opts: { selected?: boolean; inProgress?: boolean; urgent?: boolean }): CardAccent {
  if (opts.urgent) return "urgent";
  if (opts.selected || opts.inProgress) return "active";
  return null;
}
