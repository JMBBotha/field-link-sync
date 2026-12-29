/** One coming-in picture for Admin Home.
 *  Invoice buckets keep the open deposit and final balances already on the yard model.
 *  Expected rows that are not those invoices (accepted-quote deposits, hand entries, WALDA)
 *  are added once. A hand or WALDA row linked to an invoice already in the card is left out,
 *  even if the invoice auto row is still present. Rows synced from invoices never enter
 *  the expected picture (source field_lynk), so they cannot be added twice. */
import { fmtHomeRand } from "@/lib/adminHomeCount";
import type { ExpectedPicture, ExpectedRow } from "@/lib/expectedMoney";

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ComingInSplit {
  invoices: ExpectedRow[];
  extras: ExpectedRow[];
  /** Expected rows dropped because they repeat an invoice already counted. */
  dropped: ExpectedRow[];
}

export interface ComingInMoney {
  invoices: ExpectedRow[];
  extras: ExpectedRow[];
  dropped: ExpectedRow[];
  overdueRows: ExpectedRow[];
  due7Rows: ExpectedRow[];
  due30Rows: ExpectedRow[];
  extraIn30Rows: ExpectedRow[];
  extraUndatedRows: ExpectedRow[];
  extraLaterRows: ExpectedRow[];
  overdue: number;
  due7: number;
  due30: number;
  extraIn30: number;
  extraUndated: number;
  extraLater: number;
  extraDeposits: number;
  extraFinals: number;
  extraOther: number;
  /** Invoice money in 30 days, including overdue, plus dated extras in that same window. */
  coming30: number;
  coming30Label: string;
  comingUpcoming: number;
  projected: number | null;
  projectedLabel: string;
}

export function invoiceIdFromExpectedRow(row: ExpectedRow): string | null {
  const fromId = /^inv:([^:]+):/.exec(row.id);
  if (fromId) return fromId[1];
  const fromHref = /^\/admin\/invoices\/([^/?#]+)/.exec(row.href || "");
  return fromHref ? fromHref[1] : null;
}

export function quoteIdFromExpectedRow(row: ExpectedRow): string | null {
  const fromId = /^quote:([^:]+):/.exec(row.id);
  return fromId ? fromId[1] : null;
}

/** Split expected rows into invoice balances and money that is not already an invoice. */
export function splitComingInRows(rows: ExpectedRow[]): ComingInSplit {
  const invoices: ExpectedRow[] = [];
  const extras: ExpectedRow[] = [];
  const dropped: ExpectedRow[] = [];
  const invoiceIds = new Set<string>();

  for (const row of rows) {
    if (row.id.startsWith("inv:")) {
      invoices.push(row);
      const id = invoiceIdFromExpectedRow(row);
      if (id) invoiceIds.add(id);
    }
  }

  for (const row of rows) {
    if (row.id.startsWith("inv:")) continue;
    const linked = invoiceIdFromExpectedRow(row);
    if (linked && invoiceIds.has(linked)) {
      dropped.push(row);
      continue;
    }
    if (linked) {
      // Hand or WALDA row that replaced the invoice auto figure. It is the invoice balance.
      invoices.push(row);
      invoiceIds.add(linked);
      continue;
    }
    extras.push(row);
  }

  return { invoices, extras, dropped };
}

function sum(rows: ExpectedRow[]): number {
  return round2(rows.reduce((total, row) => total + row.amount, 0));
}

export function comingInMoney(model: { expected: ExpectedPicture }): ComingInMoney {
  const split = splitComingInRows(model.expected.rows);
  const overdueRows = split.invoices.filter((row) => row.overdue);
  const due7Rows = split.invoices.filter((row) => row.in7 && !row.overdue);
  const due30Rows = split.invoices.filter((row) => row.in30 && !row.in7);
  const extraIn30Rows = split.extras.filter((row) => row.in30);
  const extraUndatedRows = split.extras.filter((row) => !row.date);
  const extraLaterRows = split.extras.filter((row) => !!row.date && !row.in30);
  const overdue = sum(overdueRows);
  const due7 = sum(due7Rows);
  const due30 = sum(due30Rows);
  const extraIn30 = sum(extraIn30Rows);
  const extraUndated = sum(extraUndatedRows);
  const extraLater = sum(extraLaterRows);
  const extraDeposits = sum(split.extras.filter((row) => row.kind === "deposit"));
  const extraFinals = sum(split.extras.filter((row) => row.kind === "final"));
  const extraOther = sum(split.extras.filter((row) => row.kind === "other"));
  const coming30 = round2(overdue + due7 + due30 + extraIn30);
  const comingUpcoming = round2(due7 + due30 + extraIn30Rows.filter((row) => !row.overdue).reduce((total, row) => total + row.amount, 0));
  const cash = model.expected.cash;
  const projected = cash == null || !Number.isFinite(cash) ? null : round2(cash + coming30);
  return {
    ...split,
    overdueRows,
    due7Rows,
    due30Rows,
    extraIn30Rows,
    extraUndatedRows,
    extraLaterRows,
    overdue,
    due7,
    due30,
    extraIn30,
    extraUndated,
    extraLater,
    extraDeposits,
    extraFinals,
    extraOther,
    coming30,
    coming30Label: fmtHomeRand(coming30),
    comingUpcoming,
    projected,
    projectedLabel: projected == null ? "—" : fmtHomeRand(projected),
  };
}
