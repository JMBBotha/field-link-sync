import { useState } from "react";
import EmptyState, { emptyActionClass } from "@/components/shared/EmptyState";
import { JobCardShapeSkeleton, LoadError } from "@/components/shared/LoadStates";
import { OFFLINE_RECONNECT } from "@/lib/offlineCopy";
import { jobsEmptyCopy } from "@/lib/emptyCopy";
import { ClipboardCheck, Droplets, Wind, Wrench, Briefcase, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { ProgressRing } from "@/components/shared/ProgressRing";
import { PinStar } from "@/components/shared/PinStar";
import { filterJobCards, jobCardCounts, type JobCardFilter, type JobCardModel } from "@/lib/jobCards";

/** Design 01 (16 Dec 2026): jobs as cards. Presentational: the cards come from the page's existing jobs query. */
const FILTERS: { key: JobCardFilter; label: string }[] = [
  { key: "all", label: "All" }, { key: "on_site", label: "On site" }, { key: "booked", label: "Booked" }, { key: "late", label: "Late" }, { key: "done", label: "Done" },
];
const ICON = { install: Wind, service: Wrench, repair: Droplets, survey: ClipboardCheck, other: Briefcase };
const ICON_BG = { install: "bg-[#29A9E1]", service: "bg-emerald-700", repair: "bg-[#C2410C]", survey: "bg-violet-700", other: "bg-slate-600" };
const TONE = {
  blue: "bg-sky-50 text-[#157098] dark:bg-sky-500/15 dark:text-sky-300",
  grey: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  orange: "bg-orange-50 text-[#C2410C] dark:bg-orange-500/15 dark:text-orange-300",
};
const AV = ["bg-[#29A9E1] text-[#2B3138] dark:bg-[#136386] dark:text-white", "bg-emerald-700 text-white", "bg-violet-700 text-white"];

export function JobCard({ c, onOpen }: { c: JobCardModel; onOpen: () => void }) {
  const Icon = ICON[c.icon];
  const countdown = c.countdown && (
    <span className={cn("shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold", c.late ? "bg-orange-50 text-[#C2410C] dark:bg-orange-500/15 dark:text-orange-300" : "bg-sky-50 text-[#157098] dark:bg-sky-500/15 dark:text-sky-300")} data-testid="job-card-countdown">{c.countdown}</span>
  );
  return (
    <article data-testid="job-card" data-late={c.late || undefined} onClick={onOpen} role="link" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      className="min-w-0 cursor-pointer rounded-[20px] border border-sky-200/80 bg-white/90 p-4 shadow-sm transition hover:border-[#29A9E1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#29A9E1] dark:border-white/10 dark:bg-card">
      <div className="flex items-start gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white", ICON_BG[c.icon])} aria-hidden="true"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[17px] font-semibold leading-tight text-slate-900 dark:text-slate-100">{c.title}</h3>
          {c.sub && <p className="truncate text-[13px] text-slate-500 dark:text-slate-400">{c.sub}</p>}
        </div>
        <span className={cn("mt-1 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold", TONE[c.statusTone])}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{c.statusLabel}</span>
        <PinStar kind="job" id={c.id} className="-mr-2 -mt-2" />
      </div>
      <div className="mt-3 flex items-center gap-3 rounded-2xl border border-sky-100 bg-sky-50/60 p-3 dark:border-white/10 dark:bg-white/5">
        <ProgressRing percent={c.percent} late={c.late} />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Next step</div>
          <div className="break-words text-[15px] font-semibold text-slate-900 dark:text-slate-100">{c.nextStep}</div>
          {c.nextWhen && <div className="text-[12px] text-slate-500 dark:text-slate-400">{c.late && c.countdown ? `Was due ${c.nextWhen.replace(/^Today, /, "today ")}` : c.nextWhen}</div>}
        </div>
        <span className="hidden sm:block">{countdown}</span>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex -space-x-2">
          {c.assignees.length === 0 && <span className="rounded-lg bg-red-50 px-2 py-1 text-[12px] font-semibold text-red-600 dark:bg-red-500/15 dark:text-red-300">Unassigned</span>}
          {c.assignees.map((a, i) => <span key={a.name + i} title={a.name} className={cn("grid h-7 w-7 place-items-center rounded-full text-[11px] font-semibold ring-2 ring-white dark:ring-card", AV[i % AV.length])}>{a.initials}</span>)}
        </span>
        <span className="text-[13px] text-slate-500 dark:text-slate-400" data-testid="job-card-steps">{c.stepsDone} of {c.stepsTotal} steps</span>
        <span className="ml-auto sm:hidden">{countdown}</span>
      </div>
    </article>
  );
}

export default function JobCardsView({ cards, onOpen, empty, onAdd, loading, error, offline, onRetry }: { cards: JobCardModel[]; onOpen: (id: string) => void; onAdd?: () => void; loading?: boolean; error?: boolean; offline?: boolean; onRetry?: () => void; empty?: (filter: JobCardFilter, total: number, clear: () => void) => React.ReactNode }) {
  const [filter, setFilter] = useState<JobCardFilter>("all");
  const counts = jobCardCounts(cards);
  const shown = filterJobCards(cards, filter);
  return (
    <div className="min-w-0 space-y-3" data-testid="job-cards">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filter jobs">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}
            className={cn("inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold",
              filter === f.key ? "bg-[#29A9E1] text-[#2B3138] dark:bg-[#136386] dark:text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-card dark:text-slate-200 dark:ring-white/10")}>
            {f.label}<span className={cn("rounded-md px-1.5 text-[12px] tabular-nums", filter === f.key ? "bg-white/10" : "bg-slate-100 dark:bg-white/10")}>{counts[f.key]}</span>
          </button>
        ))}
      </div>
      {offline && cards.length > 0 && <p role="status" data-testid="job-cards-offline" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{OFFLINE_RECONNECT}</p>}
      {loading && cards.length === 0 ? <JobCardShapeSkeleton /> : (error || offline) && cards.length === 0 ? <LoadError offline={offline} onRetry={onRetry} /> : shown.length === 0 ? (empty ? empty(filter, cards.length, () => setFilter("all")) : (
        (() => { const e = jobsEmptyCopy(filter, cards.length); return (
          <EmptyState testId="job-cards-empty" icon={<CalendarDays className="h-5 w-5" />} title={e.title} why={e.why}
            action={e.action === "add" ? (onAdd ? <button type="button" onClick={onAdd} className={emptyActionClass + " bg-[#C2410C] text-white"}>{e.actionLabel}</button> : null)
              : <button type="button" onClick={() => setFilter("all")} className={emptyActionClass + " bg-white text-[#14324d] ring-1 ring-slate-200"}>{e.actionLabel}</button>} />
        ); })()
      )) : (
        <div className="grid grid-cols-1 gap-3 min-[1440px]:grid-cols-2">{shown.map((c) => <JobCard key={c.id} c={c} onOpen={() => onOpen(c.id)} />)}</div>
      )}
    </div>
  );
}
