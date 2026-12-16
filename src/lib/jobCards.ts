/**
 * Jobs as cards (design 01, 16 Dec 2026). Pure: built only from fields the Jobs page already loads
 * (status, scheduled_for, started_at, job_type, title, address, assignments). No checklist table exists,
 * so "steps" are the job's own status steps: Booked, En route, On site, Done.
 */
export type JobCardFilter = "all" | "on_site" | "booked" | "late" | "done";

export interface JobCardSource {
  id: string;
  title?: string | null;
  job_type?: string | null;
  status?: string | null;
  scheduled_for?: string | null;
  started_at?: string | null;
  place?: string | null;
  clientName?: string | null;
  assignees?: (string | null | undefined)[];
  /** The page's existing late rule (dispatch urgency). */
  late?: boolean;
}

export interface JobCardModel {
  id: string;
  title: string;
  sub: string;
  statusLabel: string;
  statusTone: "blue" | "grey" | "green" | "orange";
  stepsDone: number;
  stepsTotal: number;
  percent: number;
  nextStep: string;
  nextWhen: string | null;
  countdown: string | null;
  late: boolean;
  assignees: { initials: string; name: string }[];
  filter: Exclude<JobCardFilter, "all" | "late">;
  icon: "install" | "service" | "repair" | "survey" | "other";
}

export const JOB_STEPS = ["Booked", "En route", "On site", "Done"] as const;

const norm = (s?: string | null) => String(s || "").toLowerCase().trim();

export function stepIndex(status?: string | null): number {
  const s = norm(status);
  if (s === "completed" || s === "done" || s === "invoiced") return 4;
  if (s === "in_progress" || s === "on_site") return 2;
  if (s === "dispatched" || s === "en_route") return 1;
  return 0;
}

export function initialsOf(name?: string | null): string {
  return (name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

export function iconOf(jobType?: string | null, title?: string | null): JobCardModel["icon"] {
  const t = `${norm(jobType)} ${norm(title)}`;
  if (/install/.test(t)) return "install";
  if (/survey|quote visit|site visit/.test(t)) return "survey";
  if (/repair|leak|fault|no cool/.test(t)) return "repair";
  if (/service|maint|clean/.test(t)) return "service";
  return "other";
}

/** "in 2 hours", "in 1 day", "1 day late", "3 hours late". */
export function countdownLabel(iso: string | null | undefined, now: Date): { label: string; late: boolean } | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  const diff = t - now.getTime();
  const mins = Math.round(Math.abs(diff) / 60_000);
  const unit = mins < 60 ? [Math.max(1, mins), "min"] as const : mins < 1440 ? [Math.round(mins / 60), "hour"] as const : [Math.round(mins / 1440), "day"] as const;
  const txt = `${unit[0]} ${unit[1]}${unit[0] === 1 || unit[1] === "min" ? "" : "s"}`;
  return diff >= 0 ? { label: `in ${txt}`, late: false } : { label: `${txt} late`, late: true };
}

function whenLabel(iso: string | null | undefined, now: Date): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const day = (x: Date) => x.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" });
  const time = d.toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false });
  if (day(d) === day(now)) return `Today, ${time}`;
  const tmr = new Date(now.getTime() + 86_400_000);
  if (day(d) === day(tmr)) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

export function buildJobCard(j: JobCardSource, now = new Date()): JobCardModel {
  const idx = stepIndex(j.status);
  const names = (j.assignees || []).filter((n): n is string => !!n && !!n.trim());
  const unassigned = names.length === 0;
  const s = norm(j.status);
  const notStarted = idx === 0;
  const cd = idx < 2 ? countdownLabel(j.scheduled_for, now) : null;
  const late = idx < 4 && (!!j.late || (notStarted && !!cd?.late));
  const nextStep = idx >= 4 ? "Job done" : idx === 2 ? "Finish and sign off" : idx === 1 ? "Arrive on site" : unassigned ? "Assign a technician" : "Head out to the job";
  const type = j.job_type ? j.job_type.replace(/_/g, " ") : "";
  const title = j.title || (type ? type[0]!.toUpperCase() + type.slice(1) : "Job");
  const statusLabel = s === "on_hold" ? "On hold" : idx === 4 ? "Done" : idx === 2 ? "On site" : idx === 1 ? "En route" : late ? "Late" : "Booked";
  return {
    id: j.id,
    title,
    sub: [j.clientName, j.place].filter(Boolean).join(", "),
    statusLabel,
    statusTone: idx === 4 ? "green" : idx >= 1 ? "blue" : late || s === "on_hold" ? "orange" : "grey",
    stepsDone: Math.min(idx, JOB_STEPS.length),
    stepsTotal: JOB_STEPS.length,
    percent: Math.round((Math.min(idx, JOB_STEPS.length) / JOB_STEPS.length) * 100),
    nextStep,
    nextWhen: idx === 2 && j.started_at ? `Started ${whenLabel(j.started_at, now)?.replace(/^Today, /, "") ?? ""}`.trim() : whenLabel(j.scheduled_for, now),
    countdown: idx >= 2 ? null : cd?.label ?? null,
    late,
    assignees: names.slice(0, 3).map((n) => ({ initials: initialsOf(n), name: n })),
    filter: idx === 4 ? "done" : idx >= 1 ? "on_site" : "booked",
    icon: iconOf(j.job_type, j.title),
  };
}

export function filterJobCards(cards: JobCardModel[], f: JobCardFilter): JobCardModel[] {
  if (f === "all") return cards;
  if (f === "late") return cards.filter((c) => c.late);
  return cards.filter((c) => c.filter === f);
}

export function jobCardCounts(cards: JobCardModel[]): Record<JobCardFilter, number> {
  return { all: cards.length, on_site: filterJobCards(cards, "on_site").length, booked: filterJobCards(cards, "booked").length, late: filterJobCards(cards, "late").length, done: filterJobCards(cards, "done").length };
}
