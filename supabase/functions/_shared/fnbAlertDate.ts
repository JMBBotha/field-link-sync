/**
 * FNB alert emails carry day and month only ("31Dec"). The year comes from the
 * email received/sent timestamp. If that day and month fall after the received
 * date, the transaction belongs to the previous year. The result is never after
 * the received date. With no received date, the same rule uses today.
 */

const JOHANNESBURG = "Africa/Johannesburg";

export type FnbAlertDateInput = {
  received_at?: string | number | null;
  receivedAt?: string | number | null;
  internalDate?: string | number | null;
  internal_date?: string | number | null;
  internal_timestamp?: string | number | null;
  date?: string | number | null;
  sent_at?: string | number | null;
  sentAt?: string | number | null;
  headers?: Record<string, string> | Array<{ name?: string; value?: string }> | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

export function johannesburgYmd(at: Date): { year: number; month: number; day: number; iso: string } {
  const iso = at.toLocaleDateString("en-CA", { timeZone: JOHANNESBURG });
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month, day, iso };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

function ymd(year: number, month: number, day: number): string | null {
  if (!(year > 1990 && year < 2100 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month))) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Parse a Date header, ISO timestamp, or Gmail internalDate (ms). */
export function parseFnbAlertReceivedAt(raw: string | number | null | undefined): Date | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const ms = s.length <= 10 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function headerValue(
  headers: FnbAlertDateInput["headers"],
  name: string,
): string | null {
  if (!headers) return null;
  const want = name.toLowerCase();
  if (Array.isArray(headers)) {
    const hit = headers.find((h) => String(h?.name || "").toLowerCase() === want);
    return hit?.value ? String(hit.value) : null;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === want && v) return String(v);
  }
  return null;
}

/** Prefer received_at, then Gmail internal timestamp, then Date / sent. */
export function resolveFnbAlertReceivedAt(alert: FnbAlertDateInput | null | undefined): string | null {
  if (!alert) return null;
  const candidates: Array<string | number | null | undefined> = [
    alert.received_at,
    alert.receivedAt,
    alert.internalDate,
    alert.internal_date,
    alert.internal_timestamp,
    alert.date,
    alert.sent_at,
    alert.sentAt,
    headerValue(alert.headers, "date"),
  ];
  for (const raw of candidates) {
    const parsed = parseFnbAlertReceivedAt(raw);
    if (parsed) return parsed.toISOString();
  }
  return null;
}

/**
 * Build YYYY-MM-DD from alert day/month and the email received date.
 * Rolls back a year when day/month is after the received date, and keeps
 * stepping back over an invalid leap day. Never returns a date after as-of.
 */
export function fnbAlertTxnDate(
  day: number,
  month: number,
  receivedAt?: string | number | Date | null,
  now: Date = new Date(),
): string | null {
  if (!Number.isInteger(day) || !Number.isInteger(month)) return null;
  const received = receivedAt instanceof Date
    ? receivedAt
    : parseFnbAlertReceivedAt(receivedAt ?? null);
  const asOf = johannesburgYmd(received ?? now);
  let year = asOf.year;
  if (month > asOf.month || (month === asOf.month && day > asOf.day)) {
    year -= 1;
  }
  for (let i = 0; i < 8; i++) {
    const iso = ymd(year, month, day);
    if (iso && iso <= asOf.iso) return iso;
    year -= 1;
  }
  return asOf.iso;
}
