/** Compact payment lines for the project house Payment & installation card.
 *  Display only. Does not write dates, amounts, or payment rows. */

const TZ = "Africa/Johannesburg";

export type PaymentTone = "green" | "orange" | "red";

export type PaymentRecord = {
  amount: number;
  payment_date?: string | null;
  created_at?: string | null;
  status?: string | null;
};

export type PaymentLine = {
  key: string;
  kind: "deposit" | "later" | "balance" | "retention" | "final";
  tone: PaymentTone;
  label: string;
  amount: number;
  /** Paid date or expected date, YYYY-MM-DD. */
  date: string | null;
  dateKind: "paid" | "expected" | "none";
  /** Which expected-date editor belongs on this line, if any. */
  editPart?: "deposit" | "final" | "retention";
};

const money = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100) / 100;

export function johannesburgToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: TZ });
}

export function dayOnly(value?: string | null): string | null {
  if (!value) return null;
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.slice(0, 10)) && raw.length === 10) return raw.slice(0, 10);
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) {
    const slice = raw.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(slice) ? slice : null;
  }
  return dt.toLocaleDateString("en-CA", { timeZone: TZ });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDayYear(iso?: string | null): string {
  const day = dayOnly(iso);
  if (!day) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** A retention date earlier than the invoice itself cannot be the intended year.
 *  House 21 (0010012) stores 2026-02-01, which is before the 12 Oct 2026 issue date.
 *  Roll the year forward for display only. The stored row is left unchanged. */
export function correctRetentionExpectedYear(
  date?: string | null,
  anchor?: string | null,
): string | null {
  const day = date ? String(date).slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || null;
  const base = anchor ? String(anchor).slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(base)) return day;
  let [year, month, dom] = day.split("-").map(Number);
  let out = day;
  let guard = 0;
  while (out < base && guard < 8) {
    year += 1;
    out = `${year}-${String(month).padStart(2, "0")}-${String(dom).padStart(2, "0")}`;
    guard += 1;
  }
  return out;
}

export function toneForExpected(expected: string | null, today: string): PaymentTone {
  if (expected && expected < today) return "red";
  return "orange";
}

function paidStatus(status?: string | null): boolean {
  const s = String(status || "paid").toLowerCase();
  return s === "paid" || s === "succeeded" || s === "completed" || s === "";
}

/** Split recorded payments into the deposit slice and each later payment. */
export function splitPayments(
  payments: PaymentRecord[] | null | undefined,
  depositAmount: number,
): { depositDate: string | null; later: { amount: number; date: string | null }[] } {
  const rows = (payments || [])
    .filter((p) => paidStatus(p.status) && money(p.amount) > 0)
    .map((p) => ({ amount: money(p.amount), date: dayOnly(p.payment_date) || dayOnly(p.created_at) }))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const cap = money(depositAmount);
  let filled = 0;
  let depositDate: string | null = null;
  const later: { amount: number; date: string | null }[] = [];
  for (const row of rows) {
    let left = row.amount;
    if (cap > 0 && filled < cap - 0.005) {
      const take = Math.min(left, money(cap - filled));
      filled = money(filled + take);
      left = money(left - take);
      if (take > 0.005) depositDate = row.date;
    }
    if (left > 0.005) later.push({ amount: left, date: row.date });
  }
  return { depositDate, later };
}

export function buildPaymentLines(input: {
  depositAmount: number;
  depositPaid: number;
  depositPaidAt?: string | null;
  paidTotal: number;
  balance: number;
  total: number;
  status?: string | null;
  depositExpected?: string | null;
  finalExpected?: string | null;
  retentionExpected?: string | null;
  retentionOpen: boolean;
  payments?: PaymentRecord[] | null;
  laterPaidFallback?: number;
  today?: string;
}): PaymentLine[] {
  const today = input.today || johannesburgToday();
  const st = String(input.status || "").toLowerCase();
  if (st === "void" || st === "cancelled") return [];
  const lines: PaymentLine[] = [];
  const depositAmount = money(input.depositAmount);
  const depositPaid = money(input.depositPaid);
  const split = splitPayments(input.payments, depositAmount);
  const depositDone = depositAmount > 0 && depositPaid >= depositAmount - 0.005;

  if (depositAmount > 0 && depositDone) {
    const paidDate = split.depositDate || dayOnly(input.depositPaidAt);
    lines.push({
      key: "deposit-paid",
      kind: "deposit",
      tone: "green",
      label: "Deposit",
      amount: depositPaid,
      date: paidDate,
      dateKind: "paid",
    });
  } else if (depositAmount > 0) {
    const expected = input.depositExpected ? String(input.depositExpected).slice(0, 10) : null;
    const still = money(depositAmount - depositPaid);
    lines.push({
      key: "deposit-expected",
      kind: "deposit",
      tone: toneForExpected(expected, today),
      label: depositPaid > 0.005 ? "Deposit still due" : "Deposit",
      amount: depositPaid > 0.005 ? still : depositAmount,
      date: expected,
      dateKind: expected ? "expected" : "none",
      editPart: "deposit",
    });
    if (depositPaid > 0.005) {
      lines.unshift({
        key: "deposit-part",
        kind: "deposit",
        tone: "green",
        label: "Deposit",
        amount: depositPaid,
        date: split.depositDate || dayOnly(input.depositPaidAt),
        dateKind: "paid",
      });
    }
  }

  const later = split.later.length
    ? split.later
    : money(input.laterPaidFallback) > 0.005
      ? [{ amount: money(input.laterPaidFallback), date: null }]
      : [];
  later.forEach((row, i) => {
    lines.push({
      key: `later-${i}`,
      kind: "later",
      tone: "green",
      label: later.length > 1 ? "Payment" : "Final payment",
      amount: row.amount,
      date: row.date,
      dateKind: row.date ? "paid" : "none",
    });
  });

  const balance = money(input.balance);
  const closed = ["paid", "void", "cancelled"].includes(st) || balance <= 0.005;
  if (!closed && balance > 0.005) {
    if (input.retentionOpen) {
      const expected = input.retentionExpected ? String(input.retentionExpected).slice(0, 10) : null;
      lines.push({
        key: "retention",
        kind: "retention",
        tone: toneForExpected(expected, today),
        label: "Retention",
        amount: balance,
        date: expected,
        dateKind: expected ? "expected" : "none",
        editPart: "retention",
      });
    } else {
      const expected = input.finalExpected ? String(input.finalExpected).slice(0, 10) : null;
      lines.push({
        key: "final",
        kind: "final",
        tone: toneForExpected(expected, today),
        label: "Final payment",
        amount: balance,
        date: expected,
        dateKind: expected ? "expected" : "none",
        editPart: "final",
      });
    }
  }
  return lines;
}
