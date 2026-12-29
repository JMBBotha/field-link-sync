/**
 * Open leads next steps (Johan, 20 Dec 2026).
 * A sent quote stays on the list until it is invoiced, booked, archived, or its lead is closed.
 * These helpers only label what already happened and when a chosen follow-up or archive is due.
 * Nothing here emails a client or deletes a row.
 */
import { todayInJohannesburg } from "@/lib/todaysJobs";
import type { OpenLeadRow } from "@/lib/yardView";

const TZ = "Africa/Johannesburg";

/** Day month year, always, e.g. "25 Jan 2027". The phone locale is ignored. */
export function fmtOpenLeadDay(value?: string | null): string {
  if (!value) return "";
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+02:00`) : new Date(value);
  if (!Number.isFinite(dt.getTime())) return "";
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
}

export const FOLLOWUP_CHOICES = [
  { key: "1w", label: "Follow up in 1 week", days: 7 },
  { key: "3w", label: "Follow up in 3 weeks", days: 21 },
  { key: "6w", label: "Follow up in 6 weeks", days: 42 },
] as const;

export const ARCHIVE_CHOICES = [
  { key: "3w", label: "Archive in 3 weeks", days: 21 },
  { key: "6w", label: "Archive in 6 weeks", days: 42 },
] as const;

const DAY_MS = 86_400_000;

export function plusDaysIso(now: Date, days: number): string {
  return new Date(now.getTime() + days * DAY_MS).toISOString();
}

/** A picked calendar day becomes 08:00 in Johannesburg, so the row is due that morning. */
export function dateInputToIso(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const iso = new Date(`${ymd}T08:00:00+02:00`);
  if (!Number.isFinite(iso.getTime())) return null;
  return todayInJohannesburg(iso) === ymd ? iso.toISOString() : null;
}

/** South African entry: day/month/year, e.g. 25/01/2027. Month/day/year is rejected. */
export function dmyToIso(text: string): string | null {
  const match = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ymd = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const probe = new Date(`${ymd}T12:00:00+02:00`);
  if (!Number.isFinite(probe.getTime()) || todayInJohannesburg(probe) !== ymd) return null;
  return dateInputToIso(ymd);
}

export function jhbDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return todayInJohannesburg(new Date(t));
}

export function dayReached(iso: string | null | undefined, now: Date): boolean {
  const day = jhbDay(iso);
  return !!day && day <= todayInJohannesburg(now);
}

export function archiveDateReached(iso: string | null | undefined, now: Date): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t <= now.getTime();
}

/** Johannesburg calendar days, so "Sent 10 days ago" does not depend on the phone clock zone. */
export function sentAgoLabel(sentAt: string | null | undefined, now: Date): string {
  const sentDay = jhbDay(sentAt);
  if (!sentDay) return "Sent";
  const days = Math.round((Date.parse(`${todayInJohannesburg(now)}T00:00:00Z`) - Date.parse(`${sentDay}T00:00:00Z`)) / DAY_MS);
  if (days <= 0) return "Sent today";
  if (days === 1) return "Sent yesterday";
  return `Sent ${days} days ago`;
}

export function sentChannelLabel(channel: string | null | undefined, method: string | null | undefined): string {
  const ch = String(channel || "").toLowerCase();
  if (ch === "email") return "Mailed";
  if (ch === "whatsapp") return "Sent by WhatsApp";
  if (ch === "pdf_downloaded") return "PDF downloaded";
  if (ch === "in_person" || ch === "handed_over") return "Sent in person";
  if (ch === "other") return "Marked sent";
  if (String(method || "").toLowerCase() === "manual") return "Marked sent";
  return "Sent";
}

export type OpenLeadMark = {
  tone: "need" | "sent" | "due" | "wait" | "plain";
  label: string;
  /** Main time wording, e.g. "Sent 10 days ago". */
  ago?: string;
};

/** What already happened, and what still needs doing, for one Open leads row. */
export function openLeadMarks(row: OpenLeadRow, now = new Date()): OpenLeadMark[] {
  const marks: OpenLeadMark[] = [];
  const status = String(row.docStatus || "").toLowerCase();
  if (row.kind === "lead") {
    marks.push({ tone: "need", label: "Needs a quote" });
  } else if (status === "draft" || !status) {
    marks.push({ tone: "need", label: "Needs to be sent" });
  } else if (status === "accepted") {
    marks.push({
      tone: "sent",
      label: "Accepted",
      ago: row.sentAt ? sentAgoLabel(row.sentAt, now) : undefined,
    });
  } else if (status === "sent" || status === "viewed" || status === "expired") {
    const viewed = status === "viewed" || row.viewedAt ? " · viewed" : "";
    marks.push({
      tone: "sent",
      label: `${sentChannelLabel(row.sentChannel, row.sentMethod)}${viewed}`,
      ago: row.sentAt ? sentAgoLabel(row.sentAt, now) : undefined,
    });
  } else {
    marks.push({ tone: "plain", label: row.stage });
  }

  if (row.followupAt) {
    marks.push(dayReached(row.followupAt, now)
      ? { tone: "due", label: "Follow-up due" }
      : { tone: "wait", label: `Follow up ${fmtOpenLeadDay(row.followupAt)}` });
  }
  if (row.archiveAt && !archiveDateReached(row.archiveAt, now)) {
    marks.push({ tone: "wait", label: `Archives ${fmtOpenLeadDay(row.archiveAt)}` });
  }
  return marks;
}

export function followupDue(row: Pick<OpenLeadRow, "followupAt">, now = new Date()): boolean {
  return !!row.followupAt && dayReached(row.followupAt, now);
}

/** Due follow-ups for the daily to-do. Not now leaves them here. */
export function dueOpenLeadFollowUps(rows: OpenLeadRow[], now = new Date()): OpenLeadRow[] {
  return rows.filter((row) => followupDue(row, now));
}

const COMPANY_NAME = /\b(pty|ltd|cc|inc|trust|construction|estates?|holdings|group)\b|\(pty\)/i;

/** First name of a person. Company names, including capitals, are left out. */
export function followUpPersonFirstName(value?: string | null): string | null {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || text === "Client" || COMPANY_NAME.test(text)) return null;
  if (text === text.toUpperCase() && text.includes(" ") && /[A-Z]{3,}/.test(text)) return null;
  const first = text.split(" ")[0];
  if (!first || COMPANY_NAME.test(first)) return null;
  return first;
}

export function followUpGreeting(row: Pick<OpenLeadRow, "contactFirstName" | "customer">): string {
  const first = followUpPersonFirstName(row.contactFirstName) || followUpPersonFirstName(row.customer);
  return first ? `Hi ${first},` : "Good day,";
}

/** Site or job already stored on the quote, for the follow-up sentence. */
export function followUpPlace(row: Pick<OpenLeadRow, "place" | "detail">): string | null {
  const place = String(row.place || "").trim();
  if (place) return place;
  const house = String(row.detail?.projectHouse || "").trim();
  if (house) return house;
  const site = String(row.detail?.siteAddress || "").trim();
  return site || null;
}

export function followUpDraft(row: OpenLeadRow): { subject: string; body: string } {
  const quote = row.quoteRef || "your quote";
  const place = followUpPlace(row);
  const about = place ? `quote ${quote} for ${place}` : `quote ${quote}`;
  return {
    subject: `Following up on quote ${quote}`,
    body: `${followUpGreeting(row)}\n\nI hope you are well. I am following up on ${about}. Please let me know if you have any questions, or if you would like to get the project scheduled.`,
  };
}
