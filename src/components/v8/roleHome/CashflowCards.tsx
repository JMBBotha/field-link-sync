import { AlertCircle, Calendar } from "lucide-react";
import { useId, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmtHomeRand } from "@/lib/adminHomeCount";
import { comingInMoney } from "@/lib/comingInMoney";
import type { ExpectedRow } from "@/lib/expectedMoney";
import { comingInBreakdown, expectedRowsBreakdown, figureBreakdown, liabilitiesBarBreakdown, simpleBreakdown } from "@/lib/homeCardBreakdown";
import type { HomeMoneyFigure } from "@/lib/homeMoneyList";
import type { YardHomeModel } from "@/lib/yardView";
import { ExpectedMoneyBand, type ExpectedDraft, type InvoiceChoice } from "./ExpectedMoneyBand";
import { HomeCardPeek } from "./HomeCardPeek";
import "./cashflowCards.css";

/** Tap-to-open (i). Shows the row's existing explanation and info text, unchanged. */
export function InfoPop({ figure, label, testId }: { figure: HomeMoneyFigure; label?: string; testId?: string }) {
  const lines = [figure.explain, figure.info].filter((text, i, all) => text && all.indexOf(text) === i);
  const id = testId ?? `money-info-${figure.key}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="cf-info" data-testid={id} aria-label={`About ${label ?? figure.label}`}>
          <span aria-hidden="true">i</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="cf-pop" align="end" collisionPadding={12} data-testid={`${id}-pop`}>
        <b className="cf-pop-title">{label ?? figure.label}</b>
        {lines.map((text) => <p key={text}>{text}</p>)}
      </PopoverContent>
    </Popover>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function countShort(rows: ExpectedRow[]): string {
  const invoices = new Set<string>();
  let quotes = 0;
  let added = 0;
  for (const row of rows) {
    const inv = /^inv:([^:]+):/.exec(row.id);
    if (inv) { invoices.add(inv[1]); continue; }
    if (row.id.startsWith("quote:")) quotes += 1;
    else added += 1;
  }
  const parts: string[] = [];
  if (invoices.size) parts.push(`${invoices.size} inv.`);
  if (quotes) parts.push(`${quotes} quote${quotes === 1 ? "" : "s"}`);
  if (added) parts.push(`${added} added`);
  return parts.join(" · ");
}

/** The deposits and finals tiles carry their total as a formatted label. Read the number back for the donut split only; the displayed labels are unchanged. */
function randValue(label: string | null | undefined): number {
  if (!label) return 0;
  const neg = label.trim().startsWith("-");
  const digits = label.replace(/[^0-9.,]/g, "").replace(/,/g, ".");
  const n = Number(digits);
  if (!Number.isFinite(n)) return 0;
  return neg ? -n : n;
}

function simpleKindBreakdown(deposits: HomeMoneyFigure, finals: HomeMoneyFigure, kindTotal: number, extraOther = 0) {
  const lines = [
    { label: deposits.label, value: deposits.amountLabel },
    { label: finals.label, value: finals.amountLabel },
  ];
  if (extraOther > 0) lines.push({ label: "Other expected", value: fmtHomeRand(extraOther) });
  lines.push({ label: "Total", value: fmtHomeRand(kindTotal) });
  return simpleBreakdown("Deposits vs finals", lines);
}

function cashSub(model: YardHomeModel): string {
  const tile = model.cash;
  if (!tile.amountLabel) {
    if (tile.dateLine === "Loading…") return "Loading…";
    if (tile.dateLine === "Couldn't load") return "Couldn't load";
    return "No bank balance yet";
  }
  const names = tile.lines.map((line) => {
    const text = (line.label || "").trim() || "Bank";
    return /^fnb\b/i.test(text) ? "FNB" : text;
  });
  const day = tile.dateLine.startsWith("As at ") ? tile.dateLine.slice("As at ".length) : "";
  return [names.join(" + "), day].filter(Boolean).join(" · ");
}

function Donut({ parts, total, label, totalLabel, view }: { parts: { key: string; value: number; cls: string }[]; total: number; label: string; totalLabel?: string; view: "due" | "kind" }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const sum = parts.reduce((t, p) => t + Math.max(0, p.value), 0);
  let offset = 0;
  return (
    <div className="cf-donut" data-testid="cf-donut" data-view={view}>
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <circle cx="64" cy="64" r={r} className="cf-donut-track" />
        {sum > 0 && parts.map((p) => {
          if (p.value <= 0) return null;
          const len = (p.value / sum) * c;
          const gap = parts.filter((x) => x.value > 0).length > 1 ? 2 : 0;
          const el = (
            <circle
              key={p.key}
              cx="64" cy="64" r={r}
              className={`cf-donut-seg ${p.cls}`}
              strokeDasharray={`${Math.max(0, len - gap)} ${c - Math.max(0, len - gap)}`}
              strokeDashoffset={-offset}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="cf-donut-centre">
        <span className="cf-donut-k">{label}</span>
        <b className="cf-donut-amt" data-testid="cf-coming-total">{totalLabel ?? fmtHomeRand(total)}</b>
      </div>
    </div>
  );
}

function Bar({ label, total, totalLabel, segs, scale, testId, onOpen }: {
  label: string;
  total: number;
  totalLabel: string;
  segs: { key: string; value: number; cls: string }[];
  scale: number;
  testId: string;
  onOpen?: () => void;
}) {
  const width = scale > 0 ? Math.max(0, Math.min(100, (total / scale) * 100)) : 0;
  const segSum = segs.reduce((t, s) => t + Math.max(0, s.value), 0);
  const body = (
    <>
      <div className="cf-bar-head">
        <span>{label}</span>
        <b>{totalLabel}</b>
      </div>
      <div className="cf-bar-track" aria-hidden="true">
        <div className="cf-bar-fill" style={{ width: `${width}%` }}>
          {segSum > 0
            ? segs.filter((s) => s.value > 0).map((s) => <span key={s.key} className={s.cls} style={{ flexGrow: s.value }} />)
            : <span className="cf-seg-plain" style={{ flexGrow: 1 }} />}
        </div>
      </div>
    </>
  );
  if (!onOpen) {
    return <div className="cf-bar-row" data-testid={testId}>{body}</div>;
  }
  return (
    <button type="button" className="cf-bar-row cf-bar-open" data-testid={testId} onClick={onOpen} aria-label={`${label} ${totalLabel}`}>
      {body}
    </button>
  );
}

export function CashflowCards({
  model,
  figures,
  openKey,
  onToggle,
  invoices,
  expectOpen,
  onAddExpected,
  onExpectedStatus,
  showExpectedAdd = false,
}: {
  model: YardHomeModel;
  figures: HomeMoneyFigure[];
  openKey: string | null;
  onToggle: (key: string) => void;
  invoices?: InvoiceChoice[];
  expectOpen?: boolean;
  onAddExpected?: (draft: ExpectedDraft) => Promise<void>;
  onExpectedStatus?: (id: string, status: "received" | "cancelled") => Promise<void>;
  /** Frosted Admin Home: Add expected money lives in this card. */
  showExpectedAdd?: boolean;
}) {
  const [view, setView] = useState<"due" | "kind">("due");
  const [liabOpen, setLiabOpen] = useState(false);
  const liabId = useId();
  const by = (key: string) => figures.find((row) => row.key === key) || null;
  const cash = by("cash")!;
  const projected = by("projected")!;
  const overdue = by("overdue")!;
  const due7 = by("due7")!;
  const due30 = by("due30")!;
  const extra = by("expected-extra");
  const undated = by("expected-undated");
  const deposits = by("deposits")!;
  const finals = by("finals")!;
  const liabOver = by("liabilities-overdue");
  const liabUp = by("liabilities-upcoming");
  const liabAll = by("liabilities");

  const comingPic = comingInMoney(model);
  const overdueRows = comingPic.overdueRows;
  const due7Rows = comingPic.due7Rows;
  const due30Rows = comingPic.due30Rows;
  const coming = comingPic.coming30;
  const comingUpcoming = comingPic.comingUpcoming;
  const depositValue = Math.max(0, randValue(deposits.amountLabel)) + comingPic.extraDeposits;
  const finalValue = Math.max(0, randValue(finals.amountLabel)) + comingPic.extraFinals;
  const kindTotal = round2(depositValue + finalValue + comingPic.extraOther);
  const extraCount = comingPic.extras.length;

  const liabReady = !!liabOver && !!liabUp;
  const liabTotal = liabReady
    ? round2((liabOver!.amount || 0) + (liabUp!.amount || 0))
    : (liabAll?.amount ?? 0);
  const liabTotalLabel = liabReady ? fmtHomeRand(liabTotal) : (liabAll?.amountLabel ?? "—");
  const scale = Math.max(coming, liabTotal, 0);

  const legend = (fig: HomeMoneyFigure, count: string, cls: string) => {
    const zero = !fig.amount;
    const slice = fig.key === "overdue" ? overdueRows : fig.key === "due7" ? due7Rows : due30Rows;
    return (
      <li key={fig.key} className={zero ? "cf-legend-row cf-zero" : "cf-legend-row"}>
        <HomeCardPeek breakdown={expectedRowsBreakdown(fig.label, slice, fig.amountLabel)}>
          <button type="button" className="cf-legend-btn" data-testid={fig.testId} aria-expanded={openKey === fig.key} onClick={() => onToggle(fig.key)}>
            <span className={`cf-dot ${cls}`} aria-hidden="true" />
            <span className="cf-legend-label">{fig.label}</span>
            <span className="cf-legend-count">{count}</span>
            <b className="cf-legend-amt">{fig.amountLabel}</b>
          </button>
        </HomeCardPeek>
        <InfoPop figure={fig} />
      </li>
    );
  };

  const kindRow = (fig: HomeMoneyFigure, cls: string, n: number, unit = "inv.") => (
    <li key={fig.key} className="cf-legend-row">
      <HomeCardPeek breakdown={figureBreakdown(fig)}>
        <button type="button" className="cf-legend-btn" data-testid={fig.testId} aria-expanded={openKey === fig.key} onClick={() => onToggle(fig.key)}>
          <span className={`cf-dot ${cls}`} aria-hidden="true" />
          <span className="cf-legend-label">{fig.label}</span>
          <span className="cf-legend-count">{n ? `${n} ${unit}` : ""}</span>
          <b className="cf-legend-amt">{fig.amountLabel}</b>
          <span className="cf-legend-sub cf-kind-sub" data-testid={fig.dateTestId}>{fig.explain}</span>
        </button>
      </HomeCardPeek>
      <InfoPop figure={fig} />
    </li>
  );

  const liabRow = (fig: HomeMoneyFigure) => (
    <li key={fig.key} className={!fig.amount ? "cf-legend-row cf-zero" : "cf-legend-row"}>
      <HomeCardPeek breakdown={figureBreakdown(fig)}>
        <button type="button" className="cf-legend-btn cf-liab-btn" data-testid={fig.testId} aria-expanded={openKey === fig.key} onClick={() => onToggle(fig.key)}>
          <span className="cf-liab-text">
            <span className="cf-legend-label">{fig.label}</span>
            <span className="cf-legend-sub" data-testid={fig.dateTestId}>{fig.explain}</span>
          </span>
          <b className="cf-legend-amt">{fig.amountLabel}</b>
        </button>
      </HomeCardPeek>
      <InfoPop figure={fig} />
    </li>
  );

  return (
    <div className="cf-grid" data-testid="cashflow-cards">
      <section className="cf-card" data-testid="cf-cash-card" aria-label="Cash and balance">
        <h2 className="cf-title">Cash &amp; balance</h2>
        <div className="cf-heads">
          <div className="cf-head">
            <div className="cf-head-top">
              <span className="cf-k">Cash on hand</span>
              <InfoPop figure={cash} />
            </div>
            <HomeCardPeek breakdown={figureBreakdown(cash)}>
              <button type="button" className="cf-head-btn" data-testid={cash.testId} aria-expanded={openKey === cash.key} onClick={() => onToggle(cash.key)}>
                <b className="cf-big">{cash.amountLabel}</b>
                <span className="cf-sub" data-testid={cash.dateTestId}>{cashSub(model)}</span>
              </button>
            </HomeCardPeek>
            {cash.stale ? <span className="yard-stale" data-testid="money-stale-cash">{cash.stale}</span> : null}
          </div>
          <div className="cf-head cf-head-proj">
            <div className="cf-head-top">
              <span className="cf-k">30-day projected</span>
              <InfoPop figure={projected} />
            </div>
            <HomeCardPeek breakdown={figureBreakdown(projected, [
              { label: "Cash on hand", value: model.expected.cashLabel },
              { label: "Due in 30 days", value: comingPic.coming30Label },
            ])}>
              <button type="button" className="cf-head-btn" data-testid={projected.testId} aria-expanded={openKey === projected.key} onClick={() => onToggle(projected.key)}>
                <b className="cf-big">{projected.amountLabel}</b>
                <span className="cf-sub">{projected.amount == null ? "Enter the bank balance" : "Cash + due in 30 days"}</span>
              </button>
            </HomeCardPeek>
          </div>
        </div>

        <div className="cf-compare" data-testid="cf-compare">
          <div className="cf-compare-head">
            <span>Coming in vs liabilities</span>
            <span className="cf-legend-inline">
              <span className="inline-flex items-center gap-1"><AlertCircle className="h-3.5 w-3.5 text-[#D97706] shrink-0" aria-hidden="true" />Overdue</span>
              <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5 text-[#1689C4] shrink-0" aria-hidden="true" />Coming up</span>
            </span>
          </div>
          <HomeCardPeek breakdown={comingInBreakdown(model)}>
            <Bar
              label="Coming in (30 days)"
              total={coming}
              totalLabel={fmtHomeRand(coming)}
              scale={scale}
              testId="cf-bar-coming"
              onOpen={() => onToggle("coming")}
              segs={[
                { key: "o", value: overdue.amount || 0, cls: "cf-seg-over" },
                { key: "u", value: comingUpcoming, cls: "cf-seg-soon" },
              ]}
            />
          </HomeCardPeek>
          <HomeCardPeek breakdown={liabilitiesBarBreakdown(model)}>
            <Bar
              label="Liabilities"
              total={liabTotal}
              totalLabel={liabTotalLabel}
              scale={scale}
              testId="cf-bar-liab"
              onOpen={() => onToggle("liabilities-all")}
              segs={liabReady ? [
                { key: "o", value: liabOver!.amount || 0, cls: "cf-seg-over" },
                { key: "u", value: liabUp!.amount || 0, cls: "cf-seg-soon" },
              ] : []}
            />
          </HomeCardPeek>
        </div>

        <button
          type="button"
          className="cf-expand"
          data-testid="cf-liab-toggle"
          aria-expanded={liabOpen}
          aria-controls={liabId}
          onClick={() => setLiabOpen((v) => !v)}
        >
          <span>Liabilities breakdown</span>
          <span aria-hidden="true" className="cf-chev">{liabOpen ? "▴" : "▾"}</span>
        </button>
        {liabOpen && (
          <ul className="cf-legend" id={liabId} data-testid="cf-liab-detail">
            {liabReady ? [liabOver!, liabUp!].map(liabRow) : liabAll ? liabRow(liabAll) : null}
          </ul>
        )}
      </section>

      <section className="cf-card" data-testid="cf-coming-card" aria-label="Money coming in">
        <div className="cf-title-row">
          <h2 className="cf-title">Money coming in</h2>
          {extraCount > 0 ? <span className="rh-count" data-testid="expected-money-count">{extraCount}</span> : null}
          <div className="cf-toggle" role="group" aria-label="Show money coming in by">
            <button type="button" aria-pressed={view === "due"} data-testid="cf-view-due" onClick={() => setView("due")}>By due date</button>
            <button type="button" aria-pressed={view === "kind"} data-testid="cf-view-kind" onClick={() => setView("kind")}>Deposits vs finals</button>
          </div>
        </div>
        <div className="cf-coming">
          {view === "due" ? (
          <HomeCardPeek breakdown={comingInBreakdown(model)}>
            <button type="button" className="cf-donut-open" data-testid="cf-donut-open" onClick={() => onToggle("coming")} aria-label={`In 30 days ${fmtHomeRand(coming)}`}>
              <Donut
                view="due"
                label="In 30 days"
                total={coming}
                totalLabel={comingPic.coming30Label}
                parts={[
                  { key: "o", value: (overdue.amount || 0) + comingPic.extraIn30Rows.filter((row) => row.overdue).reduce((sum, row) => sum + row.amount, 0), cls: "cf-seg-over" },
                  { key: "7", value: (due7.amount || 0) + comingPic.extraIn30Rows.filter((row) => row.in7 && !row.overdue).reduce((sum, row) => sum + row.amount, 0), cls: "cf-seg-soon" },
                  { key: "30", value: (due30.amount || 0) + comingPic.extraIn30Rows.filter((row) => row.in30 && !row.in7).reduce((sum, row) => sum + row.amount, 0), cls: "cf-seg-later" },
                ]}
              />
            </button>
          </HomeCardPeek>
          ) : (
          <HomeCardPeek breakdown={simpleKindBreakdown(
            { ...deposits, amountLabel: fmtHomeRand(depositValue) },
            { ...finals, amountLabel: fmtHomeRand(finalValue) },
            kindTotal,
            comingPic.extraOther,
          )}>
            <button type="button" className="cf-donut-open" data-testid="cf-donut-open" onClick={() => onToggle(deposits.key)} aria-label={`Deposits and finals ${fmtHomeRand(kindTotal)}`}>
              <Donut
                view="kind"
                label="Deposits + finals"
                total={kindTotal}
                totalLabel={fmtHomeRand(kindTotal)}
                parts={[
                  { key: "d", value: depositValue, cls: "cf-seg-soon" },
                  { key: "f", value: finalValue, cls: "cf-seg-later" },
                  { key: "o", value: comingPic.extraOther, cls: "cf-seg-plain" },
                ]}
              />
            </button>
          </HomeCardPeek>
          )}
          {view === "due" ? (
            <ul className="cf-legend" data-testid="cf-legend-due">
              {legend(overdue, countShort(overdueRows), "cf-seg-over")}
              {legend(due7, countShort(due7Rows), "cf-seg-soon")}
              {legend(due30, countShort(due30Rows), "cf-seg-later")}
              {extra && comingPic.extras.length > 0 ? legend(extra, countShort(comingPic.extraIn30Rows), "cf-seg-later") : null}
              {undated && comingPic.extraUndatedRows.length > 0 ? legend(undated, countShort(comingPic.extraUndatedRows), "cf-seg-plain") : null}
            </ul>
          ) : (
            <ul className="cf-legend" data-testid="cf-legend-kind">
              {kindRow({ ...deposits, amountLabel: fmtHomeRand(depositValue) }, "cf-seg-soon", model.deposits.lines.length + comingPic.extras.filter((row) => row.kind === "deposit").length, comingPic.extraDeposits ? "items" : "inv.")}
              {kindRow({ ...finals, amountLabel: fmtHomeRand(finalValue) }, "cf-seg-later", model.finals.lines.length + comingPic.extras.filter((row) => row.kind === "final").length, comingPic.extraFinals ? "items" : "inv.")}
              {comingPic.extraOther > 0 && extra ? legend({ ...extra, amount: comingPic.extraOther, amountLabel: fmtHomeRand(comingPic.extraOther) }, `${comingPic.extras.filter((row) => row.kind === "other").length} added`, "cf-seg-plain") : null}
            </ul>
          )}
        </div>
        {showExpectedAdd ? (
          <div className="cf-expected-add expected-money-card-body">
            <ExpectedMoneyBand
              picture={model.expected}
              invoices={invoices}
              startOpen={expectOpen}
              onAdd={onAddExpected}
              onStatus={onExpectedStatus}
              showTiles={false}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

/** Open leads and Jobs stay on Home, as compact rows under the two cash cards. Admin Home keeps only Jobs. */
export function HomeCountRows({
  figures,
  openKey,
  onToggle,
  hideLeads = false,
  hideJobs = false,
}: {
  figures: HomeMoneyFigure[];
  openKey: string | null;
  onToggle: (key: string) => void;
  /** Admin Home lists the open leads by client further down, so its compact Open leads row (a second "Open leads") is left out. */
  hideLeads?: boolean;
  /** Frosted Admin Home leaves the Jobs row out as well. */
  hideJobs?: boolean;
}) {
  const rows = figures.filter((row) => (row.key === "leads" && !hideLeads) || (row.key === "jobs" && !hideJobs));
  if (!rows.length) return null;
  return (
    <ul className="cf-counts" data-testid="cf-counts">
      {rows.map((row) => (
        <li key={row.key} className="cf-count">
          <HomeCardPeek breakdown={figureBreakdown(row)}>
            <button type="button" className="cf-count-btn" data-testid={row.testId} aria-expanded={openKey === row.key} onClick={() => onToggle(row.key)}>
              <span className="cf-legend-label">{row.label}</span>
              <span className="cf-count-amt">
                {row.amountLines ? row.amountLines.join(" · ") : row.amountLabel}
              </span>
              {row.key === "leads" && <span className="cf-legend-sub">{row.explain}</span>}
            </button>
          </HomeCardPeek>
          <InfoPop figure={row} />
        </li>
      ))}
    </ul>
  );
}
