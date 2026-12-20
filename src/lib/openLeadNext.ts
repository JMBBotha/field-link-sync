/**
 * Open leads next steps (Johan, 20 Dec 2026).
 * A sent quote stays on the list until it is invoiced, booked, archived, or its lead is closed.
 * These helpers only label what already happened and when a chosen follow-up or archive is due.
 * Nothing here emails a client or deletes a row.
 */
import { fmtDay } from "@/lib/balanceDue";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import type { OpenLeadRow } from "@/lib/yardView";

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
  return Number.isFinite(iso.getTime()) ? iso.toISOString() : null;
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
    marks.push({ tone: "sent", label: row.sentAt ? `Accepted · sent ${fmtDay(row.sentAt)}` : "Accepted" });
  } else if (status === "sent" || status === "viewed" || status === "expired") {
    const sent = sentChannelLabel(row.sentChannel, row.sentMethod);
    const when = row.sentAt ? ` · ${fmtDay(row.sentAt)}` : "";
    const viewed = status === "viewed" || row.viewedAt ? " · viewed" : "";
    marks.push({ tone: "sent", label: `${sent}${when}${viewed}` });
  } else {
    marks.push({ tone: "plain", label: row.stage });
  }

  if (row.followupAt) {
    marks.push(dayReached(row.followupAt, now)
      ? { tone: "due", label: "Follow-up due" }
      : { tone: "wait", label: `Follow up ${fmtDay(row.followupAt)}` });
  }
  if (row.archiveAt && !archiveDateReached(row.archiveAt, now)) {
    marks.push({ tone: "wait", label: `Archives ${fmtDay(row.archiveAt)}` });
  }
  return marks;
}

export function followupDue(row: Pick<OpenLeadRow, "followupAt">, now = new Date()): boolean {
  return !!row.followupAt && dayReached(row.followupAt, now);
}
