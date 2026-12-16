/**
 * Week as day agendas (design 09, 16 Dec 2026). Pure grouping over the jobs Jobs already loads
 * (week jobs + the open unassigned list). Dropping a job on a day uses the existing scheduled_for update.
 */
export interface AgendaJob {
  id: string; title: string | null; status: string | null; scheduled_for: string | null;
  place?: string | null; assignee?: string | null; job_type?: string | null;
}

const CLOSED = new Set(["cancelled", "canceled", "completed"]);

export function jhbDayOf(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}
export function jhbTimeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit" });
}

export function groupWeek<T extends AgendaJob>(jobs: T[], days: string[]): Record<string, T[]> {
  const out: Record<string, T[]> = Object.fromEntries(days.map((d) => [d, [] as T[]]));
  for (const j of jobs) {
    if (!j.scheduled_for || ["cancelled", "canceled"].includes(String(j.status || "").toLowerCase())) continue;
    const d = jhbDayOf(j.scheduled_for);
    if (out[d]) out[d].push(j);
  }
  for (const d of days) out[d].sort((a, b) => String(a.scheduled_for).localeCompare(String(b.scheduled_for)));
  return out;
}

/** Open jobs with no date yet: the "Not booked yet" side list. */
export function unbookedJobs<T extends AgendaJob>(open: T[]): T[] {
  return open.filter((j) => !j.scheduled_for && !CLOSED.has(String(j.status || "").toLowerCase()));
}

/** New scheduled_for when a job is dropped on a day: keeps its time, or 08:00 for an unbooked job. */
export function dropIso(day: string, prevIso: string | null): string {
  const time = prevIso ? jhbTimeOf(prevIso) : "08:00";
  return new Date(`${day}T${time}:00+02:00`).toISOString();
}
