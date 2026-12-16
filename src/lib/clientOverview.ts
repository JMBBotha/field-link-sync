/**
 * Client detail overview (design 10, 16 Dec 2026), from rows the client page already loads
 * (customer, invoices, quotes, jobs). No new queries.
 */
type Inv = { status?: string | null; grand_total?: number | string | null; archived_at?: string | null; issue_date?: string | null; created_at?: string | null; invoice_number?: string | null; id: string };
type Job = { id: string; title?: string | null; status?: string | null; quote_id?: string | null; lead_id?: string | null; scheduled_for?: string | null; completed_at?: string | null; created_at?: string | null };
type Quote = { id: string; quote_number?: string | null; status?: string | null; created_at?: string | null; total?: number | string | null };

const DEAD_INV = new Set(["void", "cancelled", "draft"]);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function lifetimeInvoiced(invoices: Inv[]): number {
  return invoices.filter((i) => !i.archived_at && !DEAD_INV.has(String(i.status || "").toLowerCase())).reduce((s, i) => s + num(i.grand_total), 0);
}

export function lastVisit(jobs: Job[], now = new Date()): string | null {
  const t = jobs
    .map((j) => j.completed_at || (j.scheduled_for && new Date(j.scheduled_for) <= now && !["cancelled", "canceled"].includes(String(j.status || "").toLowerCase()) ? j.scheduled_for : null))
    .filter((x): x is string => !!x)
    .sort();
  return t.length ? t[t.length - 1] : null;
}

export function openJobs(jobs: Job[]): Job[] {
  const rank = (s: string) => (s === "in_progress" ? 0 : s === "en_route" || s === "dispatched" ? 1 : 2);
  return jobs
    .filter((j) => ["in_progress", "en_route", "dispatched", "scheduled", "pending"].includes(String(j.status || "").toLowerCase()))
    .sort((a, b) => rank(String(a.status)) - rank(String(b.status)) || String(a.scheduled_for || "9").localeCompare(String(b.scheduled_for || "9")));
}

export type HistoryItem = { at: string; text: string; href: string | null };
export function clientHistory(o: { jobs: Job[]; invoices: Inv[]; quotes: Quote[] }, limit = 5): HistoryItem[] {
  const items: HistoryItem[] = [];
  for (const j of o.jobs) if (j.completed_at) items.push({ at: j.completed_at, text: `Job done: ${j.title || "Job"}`, href: `/admin/jobs/${j.id}` });
  for (const i of o.invoices) if (!i.archived_at && !DEAD_INV.has(String(i.status || "").toLowerCase())) { const at = i.issue_date || i.created_at; if (at) items.push({ at, text: `Invoice ${i.invoice_number || ""}`.trim(), href: `/admin/invoices/${i.id}` }); }
  for (const q of o.quotes) if (q.created_at) items.push({ at: q.created_at, text: `Quote ${q.quote_number || "draft"}${q.status ? ` (${String(q.status).toLowerCase()})` : ""}`, href: `/admin/estimates/${q.id}` });
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export function consentLine(c: { data_consent?: boolean | null; data_consent_date?: string | null; notification_opt_in?: boolean | null }): { popia: string; messages: string } {
  const d = c.data_consent_date ? new Date(c.data_consent_date).toLocaleDateString("en-GB", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" }) : null;
  return {
    popia: c.data_consent === true ? `POPIA consent given${d ? ` ${d}` : ""}` : c.data_consent === false ? "POPIA consent declined" : "POPIA consent not recorded",
    messages: c.notification_opt_in === true ? "Service messages only: on" : c.notification_opt_in === false ? "Service messages: off" : "Service messages: not set",
  };
}
