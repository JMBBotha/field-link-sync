/** One rule for a leftover retention holdback.
 *  When the only unpaid amount is retention and its expected date is still ahead
 *  (or the date is set and has not passed), the invoice is held: no "unpaid after
 *  completion" warning, no overdue styling, and no payment reminder.
 *  Send reminder and overdue styling start only after that date has passed. */
import { invoiceRetentionOnly, shownRetentionDate } from "@/lib/expectedDateEdit";
import { fmtDayYear } from "@/lib/projectPaymentLines";
import { rand } from "@/lib/balanceDue";

const money = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100) / 100;

export type RetentionAttentionInput = {
  status?: string | null;
  paid: number;
  total: number;
  balance: number;
  depositAmount?: number | null;
  notes?: string | null;
  /** Expected retention date (YYYY-MM-DD), already resolved from stored places. */
  retentionDate?: string | null;
  today: string;
  /** Existing "still unpaid 2 days after completion" flag. Used only when the leftover is not retention. */
  unpaidAfterCompletion?: boolean;
};

export type RetentionAttention = {
  retentionOnly: boolean;
  /** Retention-only and the expected date has not passed. */
  held: boolean;
  /** Retention-only and the expected date is before today. */
  overdue: boolean;
  /** Show the red "Still unpaid N days after completion" banner. */
  showUnpaidAfterCompletion: boolean;
  /** Offer Send reminder. */
  canRemind: boolean;
  /** Calm held note, or the overdue-since line. Null when this is not retention-only. */
  note: string | null;
  date: string | null;
};

export function retentionDay(value?: string | null): string | null {
  const day = value ? String(value).slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** Stored retention date: dedicated column, else the same fallbacks the date editor uses. */
export function retentionExpectedDate(inv: {
  expected_retention_date?: string | null;
  expected_final_date?: string | null;
  due_date?: string | null;
  due_date_source?: string | null;
} | null | undefined, override?: string | null): string | null {
  return retentionDay(override) || retentionDay(shownRetentionDate(inv));
}

export function retentionHeldNote(balance: number, date?: string | null): string {
  const amount = rand(balance);
  const day = retentionDay(date);
  return day ? `Retention ${amount} held until ${fmtDayYear(day)}` : `Retention ${amount} held`;
}

export function retentionOverdueNote(date?: string | null): string {
  const day = retentionDay(date);
  return day ? `Retention overdue since ${fmtDayYear(day)}` : "Retention overdue";
}

export function retentionAttention(input: RetentionAttentionInput): RetentionAttention {
  const balance = money(input.balance);
  const today = retentionDay(input.today) || String(input.today || "").slice(0, 10);
  const date = retentionDay(input.retentionDate);
  const retentionOnly = invoiceRetentionOnly({
    status: input.status,
    paid: input.paid,
    total: input.total,
    balance,
    depositAmount: input.depositAmount,
    notes: input.notes,
  });
  if (!retentionOnly) {
    const unpaid = !!input.unpaidAfterCompletion && balance > 0.005;
    return {
      retentionOnly: false,
      held: false,
      overdue: false,
      showUnpaidAfterCompletion: unpaid,
      canRemind: unpaid,
      note: null,
      date: null,
    };
  }
  const overdue = !!date && date < today;
  const held = !overdue;
  return {
    retentionOnly: true,
    held,
    overdue,
    showUnpaidAfterCompletion: false,
    canRemind: overdue,
    note: overdue ? retentionOverdueNote(date) : retentionHeldNote(balance, date),
    date,
  };
}

/** True when Home / housekeeping / Mandy should leave this leftover out of unpaid-after-completion and overdue. */
export function retentionHeldQuiet(input: RetentionAttentionInput): boolean {
  return retentionAttention(input).held;
}
