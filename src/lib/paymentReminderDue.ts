/** When may Field Lynk nudge "Send reminder" for an unpaid invoice? (Johan 18 Dec, invoice 0010036)
 *  Pure helper shared by the invoice page button, the balance block and the reminder alert.
 *  Rules (dates are South African calendar days):
 *  1. Nothing owing, or invoice closed (draft / void / cancelled / paid) -> no reminder.
 *  2. Invoice (or a reminder) sent today -> no reminder yet.
 *  3. Expected payment date set -> reminder only once that date has passed (strictly before today).
 *  4. No expected payment date -> reminder only once the due date has passed.
 *  Expected payment date = the "Expected payment date" card (pay_expect_invoice, final part),
 *  else expected_final_payment_date / expected_final_date, else a due date the admin set by hand.
 *  Retention-only leftovers follow retentionAttention: held until the retention date, reminder only after it. */

import { retentionAttention } from "@/lib/retentionAttention";

const TZ = "Africa/Johannesburg";

export const sastToday = (now: Date = new Date()) => now.toLocaleDateString("en-CA", { timeZone: TZ });

/** YYYY-MM-DD in SAST for a date or timestamp; null when empty/invalid. */
export function sastDay(v?: string | null): string | null {
  if (!v) return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toLocaleDateString("en-CA", { timeZone: TZ });
}

/** "Mon 21 Dec" */
export function fmtWeekdayDay(day: string): string {
  return new Date(`${day}T12:00:00+02:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ }).replace(",", "");
}

export type ReminderDates = {
  status?: string | null;
  balance: number;
  /** Expected payment date the admin set (YYYY-MM-DD), if any. */
  expectedDate?: string | null;
  dueDate?: string | null;
  /** When the invoice was sent (sent_at) and when the final invoice / a reminder was sent (final_sent_at). */
  sentAt?: string | null;
  finalSentAt?: string | null;
  paid?: number;
  total?: number;
  depositAmount?: number | null;
  notes?: string | null;
  /** Retention expected date. Used only when the leftover is retention. */
  retentionDate?: string | null;
};

export type ReminderDecision = {
  /** Show "Send reminder" as an action. */
  due: boolean;
  reason: "closed" | "sent_today" | "expected_later" | "not_due_yet" | "overdue";
  /** Calm status to show instead of the reminder nudge, e.g. "Expected Mon 21 Dec". Null when a reminder is due. */
  calmLabel: string | null;
};

export function paymentReminderDecision(x: ReminderDates, today: string = sastToday()): ReminderDecision {
  const st = (x.status || "").toLowerCase();
  if ((Number(x.balance) || 0) <= 0.005 || ["draft", "void", "cancelled", "paid"].includes(st)) return { due: false, reason: "closed", calmLabel: null };
  const total = Number(x.total) || 0;
  const paid = x.paid != null ? Number(x.paid) || 0 : Math.max(0, total - (Number(x.balance) || 0));
  const held = retentionAttention({
    status: x.status,
    paid,
    total,
    balance: Number(x.balance) || 0,
    depositAmount: x.depositAmount,
    notes: x.notes,
    retentionDate: x.retentionDate,
    today,
  });
  if (held.retentionOnly) {
    return held.canRemind
      ? { due: true, reason: "overdue", calmLabel: null }
      : { due: false, reason: "expected_later", calmLabel: held.note };
  }
  const expected = sastDay(x.expectedDate);
  const due = sastDay(x.dueDate);
  const target = expected || due;
  const sentToday = [x.sentAt, x.finalSentAt].some((t) => !!t && sastDay(t) === today);
  const later = expected ? expected >= today : !!due && due >= today;
  if (sentToday) {
    const calm = later && target ? `${expected ? "Expected" : "Due"} ${fmtWeekdayDay(target)}` : "Sent today · waiting for payment";
    return { due: false, reason: "sent_today", calmLabel: calm };
  }
  if (expected) {
    return expected < today
      ? { due: true, reason: "overdue", calmLabel: null }
      : { due: false, reason: "expected_later", calmLabel: `Expected ${fmtWeekdayDay(expected)}` };
  }
  if (due && due < today) return { due: true, reason: "overdue", calmLabel: null };
  return { due: false, reason: "not_due_yet", calmLabel: due ? `Due ${fmtWeekdayDay(due)}` : "Waiting for payment" };
}

/** Pick the admin's expected payment date from the stored places, in priority order. */
export function pickExpectedDate(x: {
  payExpectFinal?: string | null;
  expectedFinalPaymentDate?: string | null;
  expectedFinalDate?: string | null;
  dueDate?: string | null;
  dueDateSource?: string | null;
  dueDateManual?: boolean | null;
}): string | null {
  return sastDay(x.payExpectFinal) || sastDay(x.expectedFinalPaymentDate) || sastDay(x.expectedFinalDate)
    || ((x.dueDateSource === "manual" || x.dueDateManual) ? sastDay(x.dueDate) : null);
}
