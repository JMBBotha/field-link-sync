/**
 * "Jobs being done today" on Admin Home.
 * A Johannesburg calendar day, not UTC midnight.
 * Booked that day, started (on site) that day, or completed that day.
 * Cancelled work is left out. Another company's rows are left out.
 */
import { inSignedInCompany } from "@/lib/adminHomeCount";
import { jhbDate } from "@/lib/drilldown";
import { buildHomeRowDetail, homeRowSubtitle, usefulJobTitle, type HomeRowDetail } from "@/lib/homeRowPlace";

const CANCELLED = new Set(["cancelled", "canceled", "resolved_before_visit"]);

export interface TodayJobRow {
  id: string;
  company_id?: string | null;
  status?: string | null;
  job_type?: string | null;
  title?: string | null;
  scheduled_for?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  customer_name?: string | null;
  address?: string | null;
  description?: string | null;
  assignee?: string | null;
  /** From the linked quote, when that quote already names a project house. */
  project_name?: string | null;
  house_no?: string | null;
  site_address?: string | null;
  line_names?: string[] | null;
  quote_number?: string | null;
  sent_at?: string | null;
  viewed_at?: string | null;
}

export interface TodayScheduleRow {
  jobId: string;
  who?: string | null;
  where?: string | null;
  client?: string | null;
}

export interface TodayCrewCard {
  id: string;
  href: string;
  who: string;
  type: string;
  where: string;
  client: string;
  place: string | null;
  detail: HomeRowDetail;
}

export function nextCalendarDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/** Inclusive start, exclusive end, both Africa/Johannesburg (UTC+2, no daylight saving). */
export function johannesburgDayBounds(day: string): { start: string; end: string } {
  return { start: `${day}T00:00:00+02:00`, end: `${nextCalendarDay(day)}T00:00:00+02:00` };
}

export function countsOnJohannesburgDay(
  job: Pick<TodayJobRow, "status" | "scheduled_for" | "started_at" | "completed_at">,
  day: string,
): boolean {
  if (CANCELLED.has(String(job.status || "").toLowerCase())) return false;
  return jhbDate(job.scheduled_for) === day || jhbDate(job.started_at) === day || jhbDate(job.completed_at) === day;
}

/**
 * Schedule rows are already the bookings for `day` (job_schedules / lead date).
 * Jobs completed or started that day are added even when the booking date is earlier,
 * so finished work does not vanish. A job dated another day, and not booked today, stays off the card.
 */
export function mergeTodayCrew(input: {
  companyId: string;
  day: string;
  schedule: TodayScheduleRow[];
  jobs: TodayJobRow[];
}): TodayCrewCard[] {
  const jobs = new Map<string, TodayJobRow>();
  for (const job of input.jobs) {
    if (!inSignedInCompany(job.company_id, input.companyId)) continue;
    if (CANCELLED.has(String(job.status || "").toLowerCase())) continue;
    jobs.set(job.id, job);
  }
  const out: TodayCrewCard[] = [];
  const seen = new Set<string>();
  const push = (job: TodayJobRow, over?: { who?: string | null; where?: string | null; client?: string | null }) => {
    if (seen.has(job.id)) return;
    seen.add(job.id);
    const client = (over?.client || job.customer_name || "Client").trim() || "Client";
    const where = (over?.where || job.address || job.title || "Job").trim() || "Job";
    const info = {
      client,
      projectName: job.project_name,
      houseNo: job.house_no,
      title: usefulJobTitle(job.title, job.job_type) || job.description,
      siteAddress: job.site_address || job.address || over?.where,
      ref: job.quote_number,
      status: job.status,
      sentAt: job.sent_at,
      viewedAt: job.viewed_at,
      createdAt: job.scheduled_for || job.started_at || job.completed_at,
      lineNames: job.line_names,
    };
    out.push({
      id: job.id,
      href: `/admin/jobs/${job.id}`,
      who: (over?.who || job.assignee || "").trim() || "Unassigned",
      type: job.job_type || job.title || "Job",
      where,
      client,
      place: homeRowSubtitle(info),
      detail: buildHomeRowDetail(info),
    });
  };
  for (const row of input.schedule) {
    const job = jobs.get(row.jobId);
    if (!job) continue;
    push(job, row);
  }
  for (const job of jobs.values()) {
    if (countsOnJohannesburgDay(job, input.day)) push(job);
  }
  return out;
}
