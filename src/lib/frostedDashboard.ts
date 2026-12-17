/**
 * v7 frosted dashboard figures (Johan approved the mockup 17 Dec 2026 23:01).
 * Pure helpers only: every figure comes from real rows passed in. Nothing here invents a number;
 * a comparison that has no earlier data returns null so the screen hides the trend pill.
 * Dates are Johannesburg calendar days ("YYYY-MM-DD"), months are "YYYY-MM".
 */
import { jhbDate } from "@/lib/drilldown";
import { isSettledPayment } from "@/lib/payments";
import { todayInJohannesburg } from "@/lib/todaysJobs";

export interface DashPayment { amount: number | string | null; payment_date: string | null; status?: string | null; gateway?: string | null }
export interface DashQuote {
  id: string;
  status: string | null;
  total: number | string | null;
  sent_at?: string | null;
  accepted_at?: string | null;
  option_group_id?: string | null;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** "R 450K", "R 2.61M", "R 950". Short labels for chart axes and goal text. */
export function randCompact(v: number): string {
  const a = Math.abs(v), s = v < 0 ? "-" : "";
  if (a >= 1_000_000) return `${s}R ${(a / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, "")}M`;
  if (a >= 1000) return `${s}R ${(a / 1000).toFixed(a >= 100_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return `${s}R ${Math.round(a)}`;
}

/** Calendar facts for the current Johannesburg month. */
export function monthFacts(now: Date = new Date()) {
  const today = todayInJohannesburg(now);
  const [y, m, d] = today.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { today, month: today.slice(0, 7), year: y, monthNo: m, day: d, daysInMonth, daysLeft: daysInMonth - d + 1 };
}

/** Month keys, oldest first, ending with the current month. */
export function monthKeys(now: Date, count: number): string[] {
  const { year, monthNo } = monthFacts(now);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(year, monthNo - 1 - i, 1));
    out.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Same day-of-month window in the month before: day 1 to min(today's day, last day of that month). */
export function lastMonthWindow(now: Date = new Date()): { from: string; to: string } {
  const { year, monthNo, day } = monthFacts(now);
  const prev = new Date(Date.UTC(year, monthNo - 2, 1));
  const py = prev.getUTCFullYear(), pm = prev.getUTCMonth() + 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const key = `${py}-${String(pm).padStart(2, "0")}`;
  return { from: `${key}-01`, to: `${key}-${String(Math.min(day, last)).padStart(2, "0")}` };
}

/** Settled payments only (paid / succeeded / completed, or a manual payment with no status). */
export function settledPayments(rows: DashPayment[]): DashPayment[] {
  return rows.filter((p) => !!p.payment_date && isSettledPayment(p));
}

export function sumPaymentsBetween(rows: DashPayment[], from: string, to: string): number {
  return r2(settledPayments(rows).filter((p) => p.payment_date!.slice(0, 10) >= from && p.payment_date!.slice(0, 10) <= to).reduce((s, p) => s + n(p.amount), 0));
}

export function paymentsByMonth(rows: DashPayment[], keys: string[]): number[] {
  const by: Record<string, number> = {};
  for (const p of settledPayments(rows)) { const k = p.payment_date!.slice(0, 7); by[k] = (by[k] || 0) + n(p.amount); }
  return keys.map((k) => r2(by[k] || 0));
}

const isAccepted = (q: DashQuote) => !!q.accepted_at || /^(accepted|invoiced|converted|won)$/i.test(String(q.status || ""));

/** Option quotes share option_group_id: a group counts once (first row seen). */
function onePerGroup(rows: DashQuote[]): DashQuote[] {
  const seen = new Set<string>();
  return rows.filter((q) => { if (!q.option_group_id) return true; if (seen.has(q.option_group_id)) return false; seen.add(q.option_group_id); return true; });
}

const inDays = (iso: string | null | undefined, from: string, to: string) => { const d = jhbDate(iso || null); return !!d && d >= from && d <= to; };

/** Quotes sent between two days (one per option group), their count, value and average (incl. VAT). */
export function sentBetween(rows: DashQuote[], from: string, to: string) {
  const sent = onePerGroup(rows.filter((q) => inDays(q.sent_at, from, to)));
  const value = r2(sent.reduce((s, q) => s + n(q.total), 0));
  return { quotes: sent, count: sent.length, value, avg: sent.length ? r2(value / sent.length) : null };
}

/** Quotes accepted between two days (by accepted_at). */
export function acceptedBetween(rows: DashQuote[], from: string, to: string) {
  const acc = rows.filter((q) => inDays(q.accepted_at, from, to));
  return { count: acc.length, value: r2(acc.reduce((s, q) => s + n(q.total), 0)) };
}

export function acceptedByMonth(rows: DashQuote[], keys: string[]): number[] {
  const by: Record<string, number> = {};
  for (const q of rows) { const d = jhbDate(q.accepted_at || null); if (d) by[d.slice(0, 7)] = (by[d.slice(0, 7)] || 0) + n(q.total); }
  return keys.map((k) => r2(by[k] || 0));
}

/** Share of quotes sent in the window that were accepted (0-100), null when none were sent. */
export function conversionBetween(rows: DashQuote[], from: string, to: string): number | null {
  const sent = sentBetween(rows, from, to).quotes;
  if (!sent.length) return null;
  return Math.round((sent.filter(isAccepted).length / sent.length) * 100);
}

/** Whole-percent change, or null when there is nothing earlier to compare with. */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || !(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Johannesburg day N days before today. */
export function daysAgo(now: Date, days: number): string {
  return todayInJohannesburg(new Date(now.getTime() - days * 86_400_000));
}

/** Monthly goal maths: straight-line projection from the month so far. */
export function goalPace(revenue: number, goal: number | null, now: Date = new Date()) {
  const f = monthFacts(now);
  const projected = r2((revenue / f.day) * f.daysInMonth);
  if (!goal || goal <= 0) return { goal: null, pct: null, stillToGo: null, projected, neededPerDay: null, onPace: null, ...f };
  const stillToGo = r2(Math.max(0, goal - revenue));
  return {
    goal,
    pct: Math.round((revenue / goal) * 100),
    stillToGo,
    projected,
    neededPerDay: r2(stillToGo / f.daysLeft),
    onPace: projected >= goal,
    ...f,
  };
}

/** Up to three round axis values from 0 to a nice maximum. */
export function niceAxis(max: number, target?: number | null): number[] {
  const top = Math.max(max, target || 0);
  if (!(top > 0)) return [0];
  const raw = top / 2;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) || raw;
  return [0, step, step * 2];
}

/** Smooth path through points (Catmull-Rom to Bezier), clamped so the curve never dips below the floor. */
export function smoothPath(pts: { x: number; y: number }[], floorY: number): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M${pts[0].x},${pts[0].y}`;
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: Math.min(floorY, p1.y + (p2.y - p0.y) / 6) };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: Math.min(floorY, p2.y - (p3.y - p1.y) / 6) };
    d += ` C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/** Month key to short label, e.g. "2026-12" -> "Dec". */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
}

export function monthName(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
}

/** Same calendar day N months earlier, clamped to the end of that month. */
export function shiftMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const py = first.getUTCFullYear(), pm = first.getUTCMonth() + 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return `${py}-${String(pm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
