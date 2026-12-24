/**
 * Field Rep Schedule v4 — pure helpers for the weekly grid, visit kinds, and role privacy.
 * Dates are Africa/Johannesburg calendar days. Commission never lives here.
 */
import { hhmm, toMinutes, fromMinutes, DEFAULT_MINUTES } from "@/lib/schedulingDefaults";
import { suburbOf } from "@/lib/visits";

export type VisitKind = "site" | "install" | "service";
export type ScheduleRole = "admin" | "owner" | "sales" | "tech";

export type ScheduleVisit = {
  key: string;
  scheduleId: string | null;
  leadId: string | null;
  jobId: string | null;
  agentId: string | null;
  date: string;
  start: string;
  end: string;
  status: string | null;
  customerName: string;
  address: string | null;
  suburb: string;
  notes: string | null;
  kind: VisitKind;
  title: string;
};

export type ScheduleRep = {
  id: string;
  name: string;
  lane: "sales" | "service" | null;
  title: string;
};

const CLOSED = new Set(["completed", "cancelled", "canceled", "resolved_before_visit"]);

export function visitKindOf(opts: {
  jobId?: string | null;
  jobType?: string | null;
  serviceType?: string | null;
  primaryIntent?: string | null;
}): VisitKind {
  const t = `${opts.jobType || ""} ${opts.serviceType || ""} ${opts.primaryIntent || ""}`.toLowerCase();
  if (opts.jobId || /install/.test(t)) return "install";
  if (/service|repair|call.?out|fault|maintenance/.test(t)) return "service";
  return "site";
}

export function visitTitle(kind: VisitKind, customerName: string): string {
  const who = customerName.trim() || "Client";
  if (kind === "install") return `Install — ${who}`;
  if (kind === "service") return `Service — ${who}`;
  return `Site Visit — ${who}`;
}

export function kindLabel(kind: VisitKind): string {
  if (kind === "install") return "Install";
  if (kind === "service") return "Service";
  return "Site Visit";
}

export function defaultEnd(start: string, kind: VisitKind): string {
  const mins = kind === "site" ? DEFAULT_MINUTES.salesVisit : DEFAULT_MINUTES.service;
  return fromMinutes(toMinutes(start || "08:00") + mins);
}

export function isClosedStatus(status: string | null | undefined): boolean {
  return CLOSED.has(String(status || "").toLowerCase());
}

export function isInProgress(status: string | null | undefined): boolean {
  return ["in_progress", "on_site", "en_route"].includes(String(status || "").toLowerCase());
}

/** Monday-start week containing `isoDate` (YYYY-MM-DD). */
export function weekDates(isoDate: string): string[] {
  const d = new Date(`${isoDate}T12:00:00+02:00`);
  const day = d.getUTCDay(); // 0 Sun … 6 Sat, but we constructed noon SAST so local UTC day is the SAST day
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() + mondayOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setUTCDate(monday.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
}

/** Five-day strip starting Monday of the week that contains `isoDate`. */
export function fiveDayStrip(isoDate: string): string[] {
  return weekDates(isoDate).slice(0, 5);
}

export function monthGrid(year: number, monthIndex: number): { iso: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(year, monthIndex, 1, 12));
  const startDow = first.getUTCDay();
  const mondayPad = startDow === 0 ? 6 : startDow - 1;
  const start = new Date(first);
  start.setUTCDate(1 - mondayPad);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    return { iso, inMonth: d.getUTCMonth() === monthIndex };
  });
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00+02:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonthsIso(iso: string, months: number): string {
  const [y, m, day] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

/**
 * POPIA: sales reps only see their own visits. Admin/owner see all, or one selected rep.
 * Techs never use this sales schedule.
 */
export function filterVisitsForViewer(
  visits: ScheduleVisit[],
  opts: { role: ScheduleRole; userId: string; selectedRepId?: string | null },
): ScheduleVisit[] {
  if (opts.role === "tech") return [];
  if (opts.role === "sales") return visits.filter((v) => v.agentId === opts.userId);
  if (opts.selectedRepId) return visits.filter((v) => v.agentId === opts.selectedRepId);
  return visits;
}

export function filterRepsForViewer(reps: ScheduleRep[], opts: { role: ScheduleRole; userId: string }): ScheduleRep[] {
  if (opts.role === "tech") return [];
  if (opts.role === "sales") return reps.filter((r) => r.id === opts.userId);
  return reps;
}

export function visitsOnDay(visits: ScheduleVisit[], date: string): ScheduleVisit[] {
  return visits
    .filter((v) => v.date === date)
    .sort((a, b) => a.start.localeCompare(b.start) || a.customerName.localeCompare(b.customerName));
}

export function hourLabel(hour: number): string {
  if (hour === 12) return "12 PM";
  if (hour < 12) return `${String(hour).padStart(2, "0")} AM`;
  return `${String(hour - 12).padStart(2, "0")} PM`;
}

export function blockStyle(start: string, end: string, gridStartHour = 8, hourPx = 72): { top: number; height: number } {
  const s = toMinutes(start || "08:00");
  const e = Math.max(s + 30, toMinutes(end || defaultEnd(start, "site")));
  const origin = gridStartHour * 60;
  return {
    top: ((s - origin) / 60) * hourPx,
    height: Math.max(36, ((e - s) / 60) * hourPx - 4),
  };
}

export function nowOffset(now: Date, gridStartHour = 8, hourPx = 72): number | null {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const mins = h * 60 + m;
  if (mins < gridStartHour * 60 || mins > 18 * 60) return null;
  return ((mins - gridStartHour * 60) / 60) * hourPx;
}

export function nowLabel(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now);
}

export function toVisit(row: {
  key: string;
  scheduleId?: string | null;
  leadId?: string | null;
  jobId?: string | null;
  agentId?: string | null;
  date: string;
  start?: string | null;
  end?: string | null;
  status?: string | null;
  customerName?: string | null;
  address?: string | null;
  notes?: string | null;
  jobType?: string | null;
  serviceType?: string | null;
  primaryIntent?: string | null;
}): ScheduleVisit {
  const kind = visitKindOf(row);
  const start = hhmm(row.start) || "08:00";
  const end = hhmm(row.end) || defaultEnd(start, kind);
  const customerName = (row.customerName || "Client").trim();
  return {
    key: row.key,
    scheduleId: row.scheduleId ?? null,
    leadId: row.leadId ?? null,
    jobId: row.jobId ?? null,
    agentId: row.agentId ?? null,
    date: row.date,
    start,
    end,
    status: row.status ?? null,
    customerName,
    address: row.address ?? null,
    suburb: suburbOf(row.address),
    notes: row.notes ?? null,
    kind,
    title: visitTitle(kind, customerName),
  };
}

export function exportScheduleCsv(visits: ScheduleVisit[], reps: ScheduleRep[]): string {
  const name = (id: string | null) => reps.find((r) => r.id === id)?.name || "";
  const header = "Date,Start,End,Type,Client,Suburb,Rep,Status";
  const lines = visits.map((v) =>
    [v.date, v.start, v.end, kindLabel(v.kind), v.customerName, v.suburb, name(v.agentId), v.status || ""]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(","),
  );
  return [header, ...lines].join("\n");
}

export function daySummary(visits: ScheduleVisit[]): { done: number; inProgress: number; upcoming: number; total: number } {
  let done = 0, inProgress = 0, upcoming = 0;
  for (const v of visits) {
    if (isClosedStatus(v.status) && String(v.status).toLowerCase() === "completed") done += 1;
    else if (isInProgress(v.status)) inProgress += 1;
    else if (!isClosedStatus(v.status)) upcoming += 1;
  }
  return { done, inProgress, upcoming, total: visits.length };
}
