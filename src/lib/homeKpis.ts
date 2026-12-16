import { formatRandWhole } from "@/lib/rand";

/**
 * Home KPI strip (design 02, 16 Dec 2026): jobs today, new leads, quotes open, ready to invoice.
 * Pure: every figure comes from data Home already loads. A tile whose source is missing is left out, never shown as 0.
 */
export type HomeKpiKey = "jobs" | "leads" | "quotes" | "invoice";

export interface HomeKpi {
  key: HomeKpiKey;
  label: string;
  value: string;
  sub: string;
  href: string;
  /** Only "Ready to invoice" is the solid blue tile. */
  solid: boolean;
}

export interface HomeKpiFigure { count: number; total: number; actionHref?: string }

export interface HomeKpiInput {
  jobsToday?: { total: number; onSite: number; booked: number; done: number; href?: string } | null;
  newLeads?: { count: number; oldestMs: number | null; href?: string } | null;
  openQuotes?: HomeKpiFigure | null;
  readyToInvoice?: HomeKpiFigure | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "4 min", "2 h", "3 days": how long the oldest new lead has waited. */
export function waitAge(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return plural(Math.floor(h / 24), "day");
}

/** Today's jobs by yard stage (waiting, en route, on site, done) into the tile's figures. */
export function jobsTodayFromStages(stages: { key: string; count: number }[] | null | undefined, total?: number | null) {
  if (!stages) return null;
  const n = (k: string) => stages.filter((s) => s.key === k).reduce((sum, s) => sum + (Number(s.count) || 0), 0);
  const onSite = n("on_site");
  const booked = n("waiting") + n("en_route");
  const done = n("done");
  return { total: total ?? onSite + booked + done, onSite, booked, done };
}

export function jobsTodaySub(j: { total: number; onSite: number; booked: number; done: number }): string {
  if (j.total === 0) return "Nothing booked today";
  const parts = [j.onSite ? `${j.onSite} on site` : null, j.booked ? `${j.booked} booked` : null, j.done ? `${j.done} done` : null].filter(Boolean);
  return parts.length ? parts.join(", ") : plural(j.total, "job");
}

export const HOME_KPI_HREF = {
  jobs: "/admin/jobs",
  leads: "/admin/requests",
  quotes: "/admin/quotes?status=sent,viewed&type=estimate",
  invoice: "/admin/invoices?state=draft",
} as const;

export function deriveHomeKpis(input: HomeKpiInput): HomeKpi[] {
  const out: HomeKpi[] = [];
  const j = input.jobsToday;
  if (j) out.push({ key: "jobs", label: "Jobs today", value: String(j.total), sub: jobsTodaySub(j), href: j.href || HOME_KPI_HREF.jobs, solid: false });
  const l = input.newLeads;
  if (l) {
    const age = l.count > 0 ? waitAge(l.oldestMs) : null;
    out.push({ key: "leads", label: "New leads", value: String(l.count), sub: l.count === 0 ? "All contacted" : age ? `Oldest waiting ${age}` : "Not contacted yet", href: l.href || HOME_KPI_HREF.leads, solid: false });
  }
  const q = input.openQuotes;
  if (q) out.push({ key: "quotes", label: "Quotes open", value: formatRandWhole(q.total), sub: q.count === 0 ? "No quotes waiting" : `${plural(q.count, "quote")} sent, not accepted`, href: q.actionHref || HOME_KPI_HREF.quotes, solid: false });
  const r = input.readyToInvoice;
  if (r) out.push({ key: "invoice", label: "Ready to invoice", value: formatRandWhole(r.total), sub: r.count === 0 ? "Nothing waiting" : `${plural(r.count, "invoice")} to send`, href: r.actionHref || HOME_KPI_HREF.invoice, solid: true });
  return out;
}

/** Home title (design 00): the day, not a greeting. "Today, Wednesday 16 December" (Johannesburg). */
export function homeDayTitle(now: Date = new Date()): string {
  const d = now.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long" }).replace(/,/g, "");
  return `Today, ${d}`;
}

/** Summary line under the title: "4 jobs booked, 3 new leads". Parts with no source are left out. */
export function homeDaySummary(kpis: HomeKpi[]): string {
  const jobs = kpis.find((k) => k.key === "jobs");
  const leads = kpis.find((k) => k.key === "leads");
  const n = (s?: string) => Number(s || 0);
  return [jobs ? plural(n(jobs.value), "job") + " booked" : null, leads ? plural(n(leads.value), "new lead") : null].filter(Boolean).join(", ");
}
