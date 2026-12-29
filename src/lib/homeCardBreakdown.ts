/** Short hover / tap-and-hold breakdowns for Home summary cards. Pure: figures already on the card. */
import { fmtHomeRand } from "@/lib/adminHomeCount";
import type { HomeKpi } from "@/lib/homeKpis";
import { comingInMoney } from "@/lib/comingInMoney";
import type { HomeMoneyFigure } from "@/lib/homeMoneyList";
import type { ExpectedRow } from "@/lib/expectedMoney";
import type { OpenLeadRow, YardHomeModel } from "@/lib/yardView";

export interface HomeCardBreakdownLine {
  label: string;
  value?: string | null;
}

export interface HomeCardBreakdown {
  title: string;
  lines: HomeCardBreakdownLine[];
}

const TOP = 5;

function take<T>(rows: T[], n = TOP): T[] {
  return rows.slice(0, n);
}

function more(total: number, shown: number): HomeCardBreakdownLine | null {
  const left = total - shown;
  return left > 0 ? { label: `${left} more in the list` } : null;
}

export function kpiBreakdown(kpi: HomeKpi): HomeCardBreakdown {
  return {
    title: kpi.label,
    lines: [
      { label: "Figure", value: kpi.value },
      { label: "Inside", value: kpi.sub },
    ],
  };
}

export function figureBreakdown(figure: HomeMoneyFigure, extra: HomeCardBreakdownLine[] = []): HomeCardBreakdown {
  const fromFigure = figure.lines.slice(0, TOP).map((line) => ({
    label: line.label,
    value: [line.amountLabel, line.dateLabel].filter(Boolean).join(" · ") || null,
  }));
  const lines = [
    figure.amountLabel ? { label: "Total", value: figure.amountLines?.join(" · ") || figure.amountLabel } : null,
    figure.explain ? { label: figure.explain } : null,
    ...fromFigure,
    ...extra,
    more(figure.lines.length, fromFigure.length),
  ].filter((line) => line !== null);
  return { title: figure.label, lines };
}

export function expectedRowsBreakdown(title: string, rows: ExpectedRow[], totalLabel?: string): HomeCardBreakdown {
  const shown = take(rows);
  const lines: HomeCardBreakdownLine[] = [
    totalLabel ? { label: "Total", value: totalLabel } : { label: `${rows.length} amount${rows.length === 1 ? "" : "s"}` },
    ...shown.map((row) => ({ label: row.label, value: [row.amountLabel, row.dateLabel].filter(Boolean).join(" · ") })),
  ];
  const tail = more(rows.length, shown.length);
  if (tail) lines.push(tail);
  if (rows.length === 0) lines.push({ label: "Nothing in this figure." });
  return { title, lines };
}

export function comingInBreakdown(model: YardHomeModel): HomeCardBreakdown {
  const coming = comingInMoney(model);
  const sum = (list: ExpectedRow[]) => fmtHomeRand(list.reduce((total, row) => total + row.amount, 0));
  const lines = [
    { label: "Overdue now", value: `${coming.overdueRows.length} · ${sum(coming.overdueRows)}` },
    { label: "Due next 7 days", value: `${coming.due7Rows.length} · ${sum(coming.due7Rows)}` },
    { label: "Rest of the 30 days", value: `${coming.due30Rows.length} · ${sum(coming.due30Rows)}` },
  ];
  if (coming.extraIn30Rows.length) {
    lines.push({ label: "Expected, not yet invoiced", value: `${coming.extraIn30Rows.length} · ${sum(coming.extraIn30Rows)}` });
  }
  lines.push({ label: "Total", value: coming.coming30Label });
  return { title: "Coming in (30 days)", lines };
}

export function liabilitiesBarBreakdown(model: YardHomeModel): HomeCardBreakdown {
  const picture = model.liabilities.liabilities;
  const lines = picture?.groups.flatMap((group) => group.rows.flatMap((row) => row.lines)) || [];
  const today = model.today;
  const overdue = lines.filter((line) => line.payDate && line.payDate < today);
  const upcoming = lines.filter((line) => !line.payDate || line.payDate >= today);
  return {
    title: "Liabilities",
    lines: [
      { label: "Overdue", value: `${overdue.length} · ${fmtHomeRand(overdue.reduce((s, l) => s + l.amount, 0))}` },
      { label: "Coming up", value: `${upcoming.length} · ${fmtHomeRand(upcoming.reduce((s, l) => s + l.amount, 0))}` },
      { label: "Total", value: model.liabilities.amountLabel ?? "—" },
    ],
  };
}

export function jobsTodayBreakdown(jobs: { total: number; onSite: number; booked: number; done: number }, crew: { who: string; client: string; type: string }[]): HomeCardBreakdown {
  const shown = take(crew);
  const lines: HomeCardBreakdownLine[] = [
    { label: "Today", value: String(jobs.total) },
    { label: "On site", value: String(jobs.onSite) },
    { label: "Booked", value: String(jobs.booked) },
    { label: "Done", value: String(jobs.done) },
    ...shown.map((row) => ({ label: `${row.who} · ${row.type}`, value: row.client })),
  ];
  const tail = more(crew.length, shown.length);
  if (tail) lines.push(tail);
  if (jobs.total === 0) lines.push({ label: "Nothing booked today." });
  return { title: "Jobs being done today", lines };
}

export function openLeadsBreakdown(rows: OpenLeadRow[]): HomeCardBreakdown {
  const stages = new Map<string, number>();
  for (const row of rows) stages.set(row.stage, (stages.get(row.stage) || 0) + 1);
  const shown = take(rows);
  const lines: HomeCardBreakdownLine[] = [
    { label: "Open", value: String(rows.length) },
    ...[...stages.entries()].map(([stage, count]) => ({ label: stage, value: String(count) })),
    ...shown.map((row) => ({ label: row.customer, value: [row.stage, row.amountLabel].filter(Boolean).join(" · ") })),
  ];
  const tail = more(rows.length, shown.length);
  if (tail) lines.push(tail);
  if (rows.length === 0) lines.push({ label: "There are no open leads." });
  return { title: "Open leads", lines };
}

export function stockBreakdown(levels: { name: string; detail: string; short?: number | null }[], pool?: string | null): HomeCardBreakdown {
  const shown = take(levels);
  const lines: HomeCardBreakdownLine[] = [
    pool ? { label: "Materials pool", value: pool } : null,
    ...shown.map((row) => ({ label: row.name, value: row.short ? `${row.short} short · ${row.detail}` : row.detail })),
  ].filter((line) => line !== null);
  const tail = more(levels.length, shown.length);
  if (tail) lines.push(tail);
  if (levels.length === 0) lines.push({ label: "No quoted materials to compare yet." });
  return { title: "Material & stock levels", lines };
}

export function expectedMoneyBreakdown(rows: ExpectedRow[], totalLabel: string): HomeCardBreakdown {
  return expectedRowsBreakdown("Expected money", rows, totalLabel);
}

export function stageBreakdown(caption: string, jobs: { customer: string; type: string; status: string }[]): HomeCardBreakdown {
  const shown = take(jobs);
  const lines: HomeCardBreakdownLine[] = [
    { label: "Jobs", value: String(jobs.length) },
    ...shown.map((job) => ({ label: job.customer, value: `${job.type} · ${job.status}` })),
  ];
  const tail = more(jobs.length, shown.length);
  if (tail) lines.push(tail);
  if (jobs.length === 0) lines.push({ label: "Nothing in this bay." });
  return { title: caption, lines };
}

export function simpleBreakdown(title: string, lines: HomeCardBreakdownLine[]): HomeCardBreakdown {
  return { title, lines };
}
