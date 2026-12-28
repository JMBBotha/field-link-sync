import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, Banknote, ClipboardCheck, Map as MapIcon, Percent, Plus, SlidersHorizontal, Tag } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { useRole } from "@/hooks/useRole";
import { useSignedInIdentity } from "@/hooks/useSignedInIdentity";
import { INBOX_ROUTE, useNewUncontactedLeads } from "@/hooks/useLeadInbox";
import { useInvoiceDue } from "@/hooks/useInvoiceDue";
import { useAdminHomeFigures } from "@/components/v8/AdminHomeFigures";
import { countsFor } from "@/components/v8/roleHome/data";
import { greetingTitle } from "@/lib/roleHome";
import { formatRandWhole } from "@/lib/rand";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import {
  acceptedBetween, acceptedByMonth, conversionBetween, daysAgo, goalPace, lastMonthWindow, monthKeys, monthLabel, monthName,
  niceAxis, paymentsByMonth, pctChange, randCompact, sentBetween, shiftMonths, smoothPath, sumPaymentsBetween,
} from "@/lib/frostedDashboard";
import { useFrostedData, useSaveRevenueGoal } from "./useFrostedData";
import { cn } from "@/lib/utils";
import { simpleBreakdown, type HomeCardBreakdown } from "@/lib/homeCardBreakdown";
import { HomeCardPeek } from "@/components/v8/roleHome/HomeCardPeek";
import { HomeSourceSheet } from "@/components/v8/roleHome/HomeSourceSheet";
import type { DashPayment, DashQuote } from "@/lib/frostedDashboard";
import "./frosted.css";

export interface FrostedPreview {
  payments: DashPayment[];
  quotes: DashQuote[];
  activeJobs: number | null;
  goal: number | null;
  owedTotal?: number | null;
  owedLines?: { id: string; label: string; amountLabel: string; href: string }[];
  /** Harness only: greeting attention counts when live queries are signed out. */
  attention?: { leads?: number; waitingCount?: number; waitingHref?: string; overdueCount?: number; overdueInvoiceId?: string };
}

interface FrostedOpen {
  title: string;
  breakdown?: HomeCardBreakdown | null;
  href: string;
  action: string;
  lines: { id: string; label: string; value: string; href: string }[];
}

type Mode = "revenue" | "quotes";
type Range = 3 | 6 | 12;

function Delta({ v, testId }: { v: number | null; testId?: string }) {
  if (v == null) return null;
  const up = v >= 0;
  return (
    <span className={cn("fd-delta", up ? "up" : "dn")} data-testid={testId} title={up ? "Up on the same point last time" : "Down on the same point last time"}>
      {up ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : <ArrowDownRight className="h-3 w-3" aria-hidden="true" />}
      {Math.abs(v)}%
    </span>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Area chart drawn at the real pixel width so the text never stretches. */
function AreaChart({ keys, values, target, height }: { keys: string[]; values: number[]; target: number | null; height: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const left = 58, right = 12, top = 10, bottom = 24;
  const ticks = niceAxis(Math.max(0, ...values), target);
  const maxV = ticks[ticks.length - 1] || 1;
  const iw = Math.max(10, w - left - right), ih = Math.max(10, height - top - bottom);
  const x = (i: number) => left + (keys.length > 1 ? (i / (keys.length - 1)) * iw : iw / 2);
  const y = (v: number) => top + ih - (v / maxV) * ih;
  const pts = values.map((v, i) => ({ x: x(i), y: y(v) }));
  const line = smoothPath(pts, top + ih);
  const area = pts.length ? `${line} L${pts[pts.length - 1].x},${top + ih} L${pts[0].x},${top + ih} Z` : "";
  const last = pts[pts.length - 1];
  const empty = values.every((v) => v === 0);
  return (
    <div ref={ref} className="fd-chart" style={{ height }} data-testid="fd-chart">
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Chart of ${keys.length} months`}>
          <defs>
            <linearGradient id="fdArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#29A9E1" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#29A9E1" stopOpacity="0.04" />
            </linearGradient>
            <linearGradient id="fdLine" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1689C4" />
              <stop offset="100%" stopColor="#29A9E1" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={left + iw} y1={y(t)} y2={y(t)} className="fd-grid" />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" className="fd-ax">{randCompact(t)}</text>
            </g>
          ))}
          {keys.map((k, i) => {
            const skip = keys.length > 6 && w < 520 && i % 2 === 1 && i !== keys.length - 1;
            return skip ? null : <text key={k} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === keys.length - 1 ? "end" : "middle"} className="fd-ax">{monthLabel(k)}</text>;
          })}
          {!empty && <path d={area} fill="url(#fdArea)" />}
          {!empty && <path d={line} fill="none" stroke="url(#fdLine)" strokeWidth={2.5} strokeLinecap="round" />}
          {target != null && target > 0 && <line x1={left} x2={left + iw} y1={y(target)} y2={y(target)} className="fd-target" data-testid="fd-target-line" />}
          {last && !empty && <><line x1={last.x} x2={last.x} y1={last.y} y2={top + ih} className="fd-drop" /><circle cx={last.x} cy={last.y} r={4.5} className="fd-dot" /></>}
          {empty && <text x={left + iw / 2} y={top + ih / 2} textAnchor="middle" className="fd-empty">Nothing recorded in these months yet</text>}
        </svg>
      )}
    </div>
  );
}

/** Semicircle gauge. Ticks every 10%, needle at the percentage (stops at the end past 100%). */
function Gauge({ pct }: { pct: number | null }) {
  const W = 300, H = 170, cx = 150, cy = 150, r = 112;
  const p = Math.max(0, Math.min(100, pct ?? 0)) / 100;
  const pt = (f: number, rad: number) => ({ x: cx - rad * Math.cos(Math.PI * f), y: cy - rad * Math.sin(Math.PI * f) });
  const arc = (f: number) => { const a = pt(0, r), b = pt(f, r); return `M${a.x},${a.y} A${r},${r} 0 0 1 ${b.x.toFixed(2)},${b.y.toFixed(2)}`; };
  const needle = pt(p, r - 30);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="fd-gauge" role="img" aria-label={pct == null ? "No goal set" : `${pct}% of the monthly goal`} data-testid="fd-gauge">
      <defs>
        <linearGradient id="fdGauge" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#1689C4" /><stop offset="100%" stopColor="#29A9E1" /></linearGradient>
      </defs>
      {Array.from({ length: 11 }, (_, i) => { const a = pt(i / 10, r + 16), b = pt(i / 10, r + (i % 5 === 0 ? 28 : 23)); return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="fd-tick" />; })}
      <path d={arc(1)} className="fd-track" />
      {pct != null && p > 0 && <path d={arc(p)} stroke="url(#fdGauge)" strokeWidth={18} strokeLinecap="round" fill="none" />}
      {pct != null && <><line x1={cx} y1={cy} x2={needle.x} y2={needle.y} className="fd-needle" /><circle cx={cx} cy={cy} r={9} className="fd-hub" /></>}
    </svg>
  );
}

function GoalEditor({ goal, canEdit, onSave, children, align = "end" }: { goal: number | null; canEdit: boolean; onSave: (v: number) => Promise<void>; children: React.ReactNode; align?: "start" | "end" | "center" }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(goal ? String(Math.round(goal)) : "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setV(goal ? String(Math.round(goal)) : ""); setErr(null); } }, [open, goal]);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await onSave(Number(v)); setOpen(false); } catch (e) { setErr(e instanceof Error ? e.message : "Could not save the goal."); } finally { setBusy(false); }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} collisionPadding={12} className="w-72 space-y-3" data-testid="fd-goal-editor">
        <div>
          <div className="text-sm font-semibold">Monthly revenue goal</div>
          <p className="text-xs text-muted-foreground">Money received this month (settled payments, incl. VAT) is measured against this.</p>
        </div>
        {canEdit ? (
          <>
            <label className="block text-xs font-medium text-muted-foreground" htmlFor="fd-goal-input">Goal in rand</label>
            <Input id="fd-goal-input" type="number" min={0} inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. 450000" className="h-11" data-testid="fd-goal-input" />
            {err && <p className="text-xs text-destructive">{err}</p>}
            <button type="button" onClick={save} disabled={busy} className="fd-pill dark w-full justify-center" data-testid="fd-goal-save">{busy ? "Saving…" : "Save goal"}</button>
          </>
        ) : (
          <p className="text-sm">{goal ? `Goal: ${formatRandWhole(goal)}` : "No goal set yet."} Only an admin can change it.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * v7 frosted dashboard (Johan approved the mockup 17 Dec 2026 23:01). Admin, owner and sales only; techs never see it.
 * Every figure is real: settled payments, quotes sent and accepted, unpaid invoices and the saved goal. A trend pill or
 * the target line only shows when there is something real to compare with.
 */
/** Splits "Good morning, Johan" so dark mode can paint the first name with the accent gradient. Light mode is unchanged. */
function GreetingText({ title }: { title: string }) {
  const i = title.indexOf(", ");
  if (i < 0) return <>{title}</>;
  return <>{title.slice(0, i + 2)}<span className="fd-greet-name">{title.slice(i + 2)}</span></>;
}

export default function FrostedDashboard({ showMapLink, preview }: { showMapLink?: boolean; preview?: FrostedPreview }) {
  const navigate = useNavigate();
  const identity = useSignedInIdentity();
  const { isAdmin } = useRole();
  const live = useFrostedData();
  const companyId = preview ? "preview" : live.companyId;
  const money = preview
    ? { data: { payments: preview.payments, quotes: preview.quotes, activeJobs: preview.activeJobs }, isLoading: false, isError: false }
    : live.money;
  const goalQ = preview ? { data: { id: "preview", raw: {}, goal: preview.goal } } : live.goal;
  const saveGoal = useSaveRevenueGoal(preview ? null : companyId);
  const figures = useAdminHomeFigures(preview ? null : companyId);
  const counts = countsFor(preview ? null : companyId, figures.source);
  const [sheet, setSheet] = useState<FrostedOpen | null>(null);
  const newLeads = useNewUncontactedLeads();
  const { summary: due, rows: dueRows } = useInvoiceDue();
  const [mode, setMode] = useState<Mode>("revenue");
  const [range, setRange] = useState<Range>(6);
  const now = new Date();
  const today = todayInJohannesburg(now);
  const month0 = `${today.slice(0, 7)}-01`;
  const lm = lastMonthWindow(now);
  const goal = goalQ.data?.goal ?? null;

  const f = useMemo(() => {
    const d = money.data; if (!d) return null;
    const keys24 = monthKeys(now, range * 2);
    const keys = keys24.slice(range);
    const series = mode === "revenue" ? paymentsByMonth(d.payments, keys24) : acceptedByMonth(d.quotes, keys24);
    const cur = series.slice(range), prev = series.slice(0, range);
    const rangeFrom = `${keys[0]}-01`;
    // Same span one range earlier, cut at the same day of the month, so a part month is compared with a part month.
    const prevFrom = `${keys24[0]}-01`, prevTo = shiftMonths(today, -range);
    const prevSum = mode === "revenue" ? sumPaymentsBetween(d.payments, prevFrom, prevTo) : acceptedBetween(d.quotes, prevFrom, prevTo).value;
    const revenueMonth = sumPaymentsBetween(d.payments, month0, today);
    const revenueBefore = sumPaymentsBetween(d.payments, lm.from, lm.to);
    const accM = acceptedBetween(d.quotes, month0, today), accB = acceptedBetween(d.quotes, lm.from, lm.to);
    const sentM = sentBetween(d.quotes, month0, today), sentB = sentBetween(d.quotes, lm.from, lm.to);
    const conv = conversionBetween(d.quotes, daysAgo(now, 89), today), convB = conversionBetween(d.quotes, daysAgo(now, 179), daysAgo(now, 90));
    const curSum = cur.reduce((s, v) => s + v, 0);
    const hasPrevData = prev.some((v) => v > 0);
    return {
      keys, cur, curSum, rangeDelta: hasPrevData ? pctChange(curSum, prevSum) : null,
      rangeRevenue: sumPaymentsBetween(d.payments, rangeFrom, today),
      rangeAccepted: acceptedBetween(d.quotes, rangeFrom, today).count,
      rangeAvg: sentBetween(d.quotes, rangeFrom, today).avg,
      revenueMonth, revenueDelta: pctChange(revenueMonth, revenueBefore),
      accM, accDelta: pctChange(accM.count, accB.count), sentM,
      avgDelta: pctChange(sentM.avg, sentB.avg),
      conv, convDelta: conv != null && convB != null ? conv - convB : null,
      today: sumPaymentsBetween(d.payments, today, today),
      activeJobs: d.activeJobs,
    };
  }, [money.data, mode, range, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const pace = goalPace(f?.revenueMonth ?? 0, goal, now);
  const outstanding = preview ? (preview.owedTotal ?? null) : (counts ? counts.owed.total : null);
  const owedLines = preview?.owedLines || (counts?.owed.lines || []).map((line) => ({ id: line.id, label: line.label, amountLabel: formatRandWhole(line.amount), href: line.href }));
  const leadCount = preview?.attention?.leads ?? (newLeads.isLoading ? 0 : newLeads.count);
  const waitingCount = preview?.attention?.waitingCount ?? (counts?.waiting.count || 0);
  const overdueCount = preview?.attention?.overdueCount ?? (due.overdue.count || 0);
  const attention = leadCount + waitingCount + overdueCount;
  const overdueRows = (dueRows || []).filter((row) => !row.waiting && row.days > 0);
  const waitingHref = preview?.attention?.waitingHref || (waitingCount === 1 && counts?.waiting.lines[0]?.href ? counts.waiting.lines[0].href : "/admin/invoices?state=draft");
  const overdueHref = preview?.attention?.overdueInvoiceId
    ? `/admin/invoices/${preview.attention.overdueInvoiceId}`
    : (overdueCount === 1 && overdueRows[0] ? `/admin/invoices/${overdueRows[0].invoice_id}` : "/admin/invoices?due=overdue");
  const attentionGroups = [
    leadCount > 0 ? { id: "leads", label: leadCount === 1 ? "1 new lead" : `${leadCount} new leads`, value: String(leadCount), href: INBOX_ROUTE } : null,
    waitingCount > 0 ? { id: "waiting", label: waitingCount === 1 ? "1 invoice to send" : `${waitingCount} invoices to send`, value: String(waitingCount), href: waitingHref } : null,
    overdueCount > 0 ? { id: "overdue", label: overdueCount === 1 ? "1 overdue invoice" : `${overdueCount} overdue invoices`, value: String(overdueCount), href: overdueHref } : null,
  ].filter((row): row is { id: string; label: string; value: string; href: string } => !!row);
  const attentionLabel = `${attention} item${attention === 1 ? "" : "s"} need${attention === 1 ? "s" : ""} your attention`;
  const openAttention = () => {
    if (attentionGroups.length === 1) { navigate(attentionGroups[0].href); return; }
    if (attentionGroups.length < 2) return;
    openSheet({
      title: "Needs your attention",
      href: attentionGroups[0].href,
      action: `Open ${attentionGroups[0].label}`,
      lines: attentionGroups.map((group) => ({ id: group.id, label: group.label, value: group.value, href: group.href })),
    });
  };
  const dateLine = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" });
  const loading = money.isLoading;
  const failed = money.isError;
  const dash = loading ? "…" : "—";
  const fig = (v: number | null | undefined) => (v == null ? dash : formatRandWhole(v));
  const onSaveGoal = (v: number) => saveGoal(goalQ.data?.id || null, goalQ.data?.raw || {}, v);
  const monthNow = monthName(today.slice(0, 7));
  const monthKey = today.slice(0, 7);
  const paidMonthHref = `/admin/invoices?state=paid&period=${monthKey}`;
  const paidTodayHref = "/admin/invoices?state=paid&period=today";
  const acceptedHref = "/admin/quotes?status=accepted&type=estimate";
  const quotesHref = "/admin/quotes?type=estimate";
  const unpaidHref = "/admin/invoices?state=unpaid";
  const jobsHref = "/admin/jobs";
  const monthPayments = (money.data?.payments || []).filter((row) => (row.payment_date || "").slice(0, 7) === monthKey);
  const openSheet = (next: FrostedOpen) => setSheet(next);

  return (
    <div className="fd-dash" data-testid="fd-dashboard">
      <div className="fd-head">
        <div className="min-w-0">
          <h1 className="fd-greet" data-testid="fd-greeting"><GreetingText title={greetingTitle(now, identity?.name)} /></h1>
          <p className="fd-gsub" data-testid="fd-date">{dateLine}{" · "}{attention > 0 ? <button type="button" className="fd-attention" data-testid="fd-attention" onClick={openAttention}>{attentionLabel}</button> : "Nothing waiting on you"}</p>
          <span className="fd-live" data-testid="fd-live">
            <i aria-hidden="true" />
            Live
            {f ? <> · <HomeCardPeek breakdown={simpleBreakdown("Money received today", [{ label: "Today", value: formatRandWhole(f.today) }, { label: "Opens paid invoices dated today" }])}><Link to={paidTodayHref} className="fd-live-link">{formatRandWhole(f.today)} today</Link></HomeCardPeek></> : null}
            {f && f.activeJobs != null ? <> · <HomeCardPeek breakdown={simpleBreakdown("Active jobs", [{ label: "In progress or dispatched", value: String(f.activeJobs) }])}><Link to={jobsHref} className="fd-live-link">{f.activeJobs} active job{f.activeJobs === 1 ? "" : "s"}</Link></HomeCardPeek></> : null}
          </span>
        </div>
        <div className="fd-hbtns">
          {showMapLink && <button type="button" className="fd-pill light fd-live-map" onClick={() => navigate("/admin/map")} data-testid="fd-live-map"><MapIcon className="h-4 w-4" aria-hidden="true" />Live map</button>}
          <button type="button" className="fd-pill dark" onClick={() => navigate("/admin/quote-builder")} data-testid="fd-new-quote"><Plus className="h-4 w-4" aria-hidden="true" />New Quote</button>
        </div>
      </div>

      {failed && <div className="fd-card fd-note" role="status">The dashboard figures could not be loaded. The daily money list below still works.</div>}

      <div className="fd-row1">
        <div className="fd-revcol">
          <section className="fd-card fd-rc" data-testid="fd-revenue-card">
            <div className="fd-ct">
              <div className="min-w-0">
                <h2>{mode === "revenue" ? "Revenue" : "Accepted quotes"}</h2>
                <p>
                  <span>{f ? `${randCompact(f.curSum)} in the last ${range} months · ${monthNow} so far` : loading ? "Loading…" : "No figures yet"}</span>
                  <Delta v={f?.rangeDelta ?? null} testId="fd-range-delta" />
                </p>
              </div>
              <div className="fd-togs">
                <div className="fd-tog" role="group" aria-label="Chart figure">
                  <button type="button" aria-pressed={mode === "revenue"} className={cn(mode === "revenue" && "on")} onClick={() => setMode("revenue")}>Revenue</button>
                  <button type="button" aria-pressed={mode === "quotes"} className={cn(mode === "quotes" && "on")} onClick={() => setMode("quotes")}>Quotes</button>
                </div>
                <div className="fd-tog" role="group" aria-label="Months shown">
                  {([3, 6, 12] as Range[]).map((r) => <button key={r} type="button" aria-pressed={range === r} className={cn(range === r && "on")} onClick={() => setRange(r)}>{r}M</button>)}
                </div>
              </div>
            </div>
            <div className="fd-legend" aria-hidden="true">
              <span><i />{mode === "revenue" ? "Money received" : "Quotes accepted (value)"}</span>
              {mode === "revenue" && goal != null && <span><i className="d" />Monthly goal</span>}
            </div>
            {f ? (
              <HomeCardPeek breakdown={simpleBreakdown(mode === "revenue" ? "Revenue" : "Accepted quotes", [
                { label: `Last ${range} months`, value: randCompact(f.curSum) },
                ...f.keys.map((key, i) => ({ label: monthLabel(key), value: randCompact(f.cur[i] || 0) })),
              ])}>
                <Link to={mode === "revenue" ? paidMonthHref : acceptedHref} className="fd-chart-open" data-testid="fd-chart-open" onClick={(event) => {
                  event.preventDefault();
                  openSheet({
                    title: mode === "revenue" ? "Revenue" : "Accepted quotes",
                    breakdown: simpleBreakdown(mode === "revenue" ? "Revenue" : "Accepted quotes", [
                      { label: `Last ${range} months`, value: randCompact(f.curSum) },
                      ...f.keys.map((key, i) => ({ label: monthLabel(key), value: randCompact(f.cur[i] || 0) })),
                    ]),
                    href: mode === "revenue" ? paidMonthHref : acceptedHref,
                    action: "Open the list",
                    lines: monthPayments.map((row, i) => ({ id: `pay-${i}`, label: row.payment_date || "Payment", value: formatRandWhole(Number(row.amount) || 0), href: paidMonthHref })),
                  });
                }}>
                  <AreaChart keys={f.keys} values={f.cur} target={mode === "revenue" ? goal : null} height={220} />
                </Link>
              </HomeCardPeek>
            ) : <div className="fd-chart fd-chart-wait" style={{ height: 220 }}>{loading ? "Loading…" : "No figures"}</div>}
          </section>
          <section className="fd-card fd-range-stats" data-testid="fd-range-stats">
            <div className="fd-mini four">
              <HomeCardPeek breakdown={simpleBreakdown("Revenue", [{ label: `Last ${range} months`, value: fig(f?.rangeRevenue) }, { label: "Settled payments, incl. VAT" }])}>
                <Link to={paidMonthHref} className="fd-mt" data-testid="fd-mini-revenue" onClick={(event) => { event.preventDefault(); openSheet({ title: "Revenue", breakdown: simpleBreakdown("Revenue", [{ label: `Last ${range} months`, value: fig(f?.rangeRevenue) }, { label: "Settled payments, incl. VAT" }]), href: paidMonthHref, action: "Open paid invoices", lines: monthPayments.map((row, i) => ({ id: `rev-${i}`, label: row.payment_date || "Payment", value: formatRandWhole(Number(row.amount) || 0), href: paidMonthHref })) }); }}><span>Revenue</span><b>{fig(f?.rangeRevenue)}</b></Link>
              </HomeCardPeek>
              <HomeCardPeek breakdown={simpleBreakdown("Accepted Quotes", [{ label: `Last ${range} months`, value: f ? String(f.rangeAccepted) : dash }, { label: "Quotes accepted in this range" }])}>
                <Link to={acceptedHref} className="fd-mt" data-testid="fd-mini-accepted" onClick={(event) => { event.preventDefault(); openSheet({ title: "Accepted Quotes", breakdown: simpleBreakdown("Accepted Quotes", [{ label: `Last ${range} months`, value: f ? String(f.rangeAccepted) : dash }, { label: "Quotes accepted in this range" }]), href: acceptedHref, action: "Open accepted quotes", lines: [] }); }}><span>Accepted Quotes</span><b>{f ? f.rangeAccepted : dash}</b></Link>
              </HomeCardPeek>
              <HomeCardPeek breakdown={simpleBreakdown("Avg Quote", [{ label: `Last ${range} months`, value: fig(f?.rangeAvg) }, { label: "Average of quotes sent, incl. VAT" }])}>
                <Link to={quotesHref} className="fd-mt" data-testid="fd-mini-avg" onClick={(event) => { event.preventDefault(); openSheet({ title: "Avg Quote", breakdown: simpleBreakdown("Avg Quote", [{ label: `Last ${range} months`, value: fig(f?.rangeAvg) }, { label: "Average of quotes sent, incl. VAT" }]), href: quotesHref, action: "Open quotes", lines: [] }); }}><span>Avg Quote</span><b>{fig(f?.rangeAvg)}</b></Link>
              </HomeCardPeek>
              <HomeCardPeek breakdown={simpleBreakdown("Outstanding", [{ label: "Unpaid invoices", value: fig(outstanding) }, { label: "Balance still owing after payments and credit notes" }])}>
                <Link to={unpaidHref} className="fd-mt" data-testid="fd-mini-outstanding" onClick={(event) => { event.preventDefault(); openSheet({ title: "Outstanding", breakdown: simpleBreakdown("Outstanding", [{ label: "Unpaid invoices", value: fig(outstanding) }, { label: "Balance still owing after payments and credit notes" }]), href: unpaidHref, action: "Open unpaid invoices", lines: owedLines.map((line) => ({ id: line.id, label: line.label, value: line.amountLabel, href: line.href })) }); }}><span>Outstanding</span><b>{fig(outstanding)}</b></Link>
              </HomeCardPeek>
            </div>
          </section>
        </div>

        <section className="fd-card fd-rc fd-goal-card" data-testid="fd-goal-card">
          <div className="fd-ct">
            <div className="fd-goal-head">
              <h2>Monthly goal</h2>
              <div className="fd-goal-tools">
                <GoalEditor goal={goal} canEdit={isAdmin} onSave={onSaveGoal}>
                  <button type="button" className="fd-goal-edit" data-testid="fd-customize" aria-label="Customize: monthly goal" title="Customize: monthly goal"><SlidersHorizontal className="h-4 w-4" aria-hidden="true" /></button>
                </GoalEditor>
                {pace.onPace != null && f && <span className={cn("fd-pace", !pace.onPace && "behind")} data-testid="fd-pace"><i aria-hidden="true" />{pace.onPace ? "On pace" : "Behind"}</span>}
              </div>
            </div>
            <p><span>{goal != null ? `Revenue against the ${randCompact(goal)} goal` : "No monthly goal saved yet"}</span></p>
          </div>
          <div className="fd-gwrap">
            <HomeCardPeek breakdown={simpleBreakdown("Monthly goal", [
              { label: "Received this month", value: fig(f?.revenueMonth) },
              { label: "Goal", value: goal != null ? randCompact(goal) : "Not set" },
              { label: "Progress", value: goal != null && f ? `${pace.pct}%` : dash },
            ])}>
              <Link to={paidMonthHref} className="fd-goal-open" data-testid="fd-goal-open">
                <Gauge pct={goal != null && f ? pace.pct : null} />
              </Link>
            </HomeCardPeek>
            <div className="fd-gval">
              {goal != null ? (
                <>
                  <b data-testid="fd-goal-pct">{f ? `${pace.pct}%` : dash}</b>
                  <GoalEditor goal={goal} canEdit={isAdmin} onSave={onSaveGoal} align="center">
                    <button type="button" className="fd-goal-link" data-testid="fd-goal-target">of the {randCompact(goal)} goal{isAdmin ? " · change" : ""}</button>
                  </GoalEditor>
                </>
              ) : (
                <GoalEditor goal={null} canEdit={isAdmin} onSave={onSaveGoal} align="center">
                  <button type="button" className="fd-pill dark" data-testid="fd-goal-set">{isAdmin ? "Set a monthly goal" : "No goal set"}</button>
                </GoalEditor>
              )}
            </div>
          </div>
          <div className="fd-mini three">
            <HomeCardPeek breakdown={simpleBreakdown("Still to go", [{ label: "Goal minus received", value: pace.stillToGo != null && f ? randCompact(pace.stillToGo) : dash }, { label: "Received this month", value: fig(f?.revenueMonth) }])}>
              <Link to={paidMonthHref} className="fd-mt" data-testid="fd-mini-still"><span>Still to go</span><b>{pace.stillToGo != null && f ? randCompact(pace.stillToGo) : dash}</b></Link>
            </HomeCardPeek>
            <HomeCardPeek breakdown={simpleBreakdown("Projected", [{ label: "Straight-line from this month so far", value: f ? randCompact(pace.projected) : dash }, { label: "Received this month", value: fig(f?.revenueMonth) }])}>
              <Link to={paidMonthHref} className="fd-mt" data-testid="fd-mini-projected"><span>Projected</span><b>{f ? randCompact(pace.projected) : dash}</b></Link>
            </HomeCardPeek>
            <HomeCardPeek breakdown={simpleBreakdown("Needed per day", [{ label: "Still to go, split across days left", value: pace.neededPerDay != null && f ? randCompact(pace.neededPerDay) : dash }, { label: "Days left", value: String(pace.daysLeft) }])}>
              <Link to={paidMonthHref} className="fd-mt" data-testid="fd-mini-needed"><span>Needed per day</span><b>{pace.neededPerDay != null && f ? randCompact(pace.neededPerDay) : dash}</b></Link>
            </HomeCardPeek>
          </div>
        </section>
      </div>

      <div className="fd-row2">
        <HomeCardPeek breakdown={simpleBreakdown("Revenue this month", [{ label: "Money received", value: fig(f?.revenueMonth) }, { label: "Month to date, settled payments" }])}>
          <button type="button" className="fd-card fd-kpi" onClick={() => openSheet({ title: "Revenue this month", breakdown: simpleBreakdown("Revenue this month", [{ label: "Money received", value: fig(f?.revenueMonth) }, { label: "Month to date, settled payments" }]), href: paidMonthHref, action: "Open paid invoices", lines: monthPayments.map((row, i) => ({ id: `kpi-rev-${i}`, label: row.payment_date || "Payment", value: formatRandWhole(Number(row.amount) || 0), href: paidMonthHref })) })} data-testid="fd-kpi-revenue">
            <div className="fd-kpi-top"><span className="fd-ib t-blue"><Banknote className="h-[18px] w-[18px]" aria-hidden="true" /></span><Delta v={f?.revenueDelta ?? null} /></div>
            <div className="fd-kpi-fig">{fig(f?.revenueMonth)}</div>
            <div className="fd-kpi-lab">Revenue this month</div>
            <div className="fd-kpi-sub">Money received, month to date</div>
          </button>
        </HomeCardPeek>
        <HomeCardPeek breakdown={simpleBreakdown("Accepted quotes", [{ label: "This month", value: f ? String(f.accM.count) : dash }, { label: "Value", value: f ? formatRandWhole(f.accM.value) : dash }, { label: "Sent this month", value: f ? String(f.sentM.count) : dash }])}>
          <button type="button" className="fd-card fd-kpi" onClick={() => openSheet({ title: "Accepted quotes", breakdown: simpleBreakdown("Accepted quotes", [{ label: "This month", value: f ? String(f.accM.count) : dash }, { label: "Value", value: f ? formatRandWhole(f.accM.value) : dash }, { label: "Sent this month", value: f ? String(f.sentM.count) : dash }]), href: acceptedHref, action: "Open accepted quotes", lines: [] })} data-testid="fd-kpi-accepted">
            <div className="fd-kpi-top"><span className="fd-ib t-orange"><ClipboardCheck className="h-[18px] w-[18px]" aria-hidden="true" /></span><Delta v={f?.accDelta ?? null} /></div>
            <div className="fd-kpi-fig">{f ? f.accM.count : dash}</div>
            <div className="fd-kpi-lab">Accepted quotes</div>
            <div className="fd-kpi-sub">{f ? `${formatRandWhole(f.accM.value)} · ${f.sentM.count} sent this month` : "This month"}</div>
          </button>
        </HomeCardPeek>
        <HomeCardPeek breakdown={simpleBreakdown("Avg quote value", [{ label: "Average", value: fig(f?.sentM.avg) }, { label: "Quotes sent this month", value: f ? String(f.sentM.count) : dash }, { label: "Incl. VAT" }])}>
          <button type="button" className="fd-card fd-kpi" onClick={() => openSheet({ title: "Avg quote value", breakdown: simpleBreakdown("Avg quote value", [{ label: "Average", value: fig(f?.sentM.avg) }, { label: "Quotes sent this month", value: f ? String(f.sentM.count) : dash }, { label: "Incl. VAT" }]), href: quotesHref, action: "Open quotes", lines: [] })} data-testid="fd-kpi-avg">
            <div className="fd-kpi-top"><span className="fd-ib t-green"><Tag className="h-[18px] w-[18px]" aria-hidden="true" /></span><Delta v={f?.avgDelta ?? null} /></div>
            <div className="fd-kpi-fig">{fig(f?.sentM.avg)}</div>
            <div className="fd-kpi-lab">Avg quote value</div>
            <div className="fd-kpi-sub">Incl. VAT, quotes sent this month</div>
          </button>
        </HomeCardPeek>
        <HomeCardPeek breakdown={simpleBreakdown("Quote conversion", [{ label: "Last 90 days", value: f?.conv != null ? `${f.conv}%` : dash }, { label: "Accepted ÷ quotes sent" }])}>
          <button type="button" className="fd-card fd-kpi" onClick={() => openSheet({ title: "Quote conversion", breakdown: simpleBreakdown("Quote conversion", [{ label: "Last 90 days", value: f?.conv != null ? `${f.conv}%` : dash }, { label: "Accepted ÷ quotes sent" }]), href: "/admin/quotes?type=estimate&period=90d", action: "Open quotes", lines: [] })} data-testid="fd-kpi-conversion">
            <div className="fd-kpi-top"><span className="fd-ib t-yellow"><Percent className="h-[18px] w-[18px]" aria-hidden="true" /></span>{f?.convDelta != null && <span className={cn("fd-delta", f.convDelta >= 0 ? "up" : "dn")} title="Points up or down on the 90 days before">{f.convDelta >= 0 ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : <ArrowDownRight className="h-3 w-3" aria-hidden="true" />}{Math.abs(f.convDelta)} pts</span>}</div>
            <div className="fd-kpi-fig">{f?.conv != null ? `${f.conv}%` : dash}</div>
            <div className="fd-kpi-lab">Quote conversion</div>
            <div className="fd-kpi-sub">Accepted ÷ quotes sent, last 90 days</div>
          </button>
        </HomeCardPeek>
      </div>
      {sheet && (
        <HomeSourceSheet title={sheet.title} breakdown={sheet.breakdown} href={sheet.href} action={sheet.action} onClose={() => setSheet(null)}>
          <ul className="yard-lines" data-testid="fd-source-lines">
            {sheet.lines.map((line) => (
              <li key={line.id}>
                <Link to={line.href} data-testid={`fd-source-line-${line.id}`}>
                  <span>{line.label}</span>
                  <b>{line.value}</b>
                </Link>
              </li>
            ))}
            {sheet.lines.length === 0 && <li className="rh-muted">Nothing in this figure.</li>}
          </ul>
        </HomeSourceSheet>
      )}
    </div>
  );
}
