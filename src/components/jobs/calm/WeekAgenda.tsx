import { useState } from "react";
import { cn } from "@/lib/utils";
import EmptyState from "@/components/shared/EmptyState";
import { groupWeek, jhbTimeOf, unbookedJobs, type AgendaJob } from "@/lib/weekAgenda";

const initials = (n?: string | null) => (n || "").split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";
const TYPE_EDGE: Record<string, string> = { installation: "#29A9E1", service: "#16A34A", repair: "#DC2626", site_survey: "#7C3AED" };

/**
 * Design 09: one list per day in time order, with "Not booked yet" on the side.
 * Drag a job onto a day (mouse/pen), or use "Book on" (touch). Both call onMove, the existing scheduled_for update.
 */
export default function WeekAgenda({ days, today, jobs, open, onOpen, onMove, nowLabel }: {
  days: { day: string; label: string }[]; today: string; jobs: AgendaJob[]; open: AgendaJob[];
  onOpen: (id: string) => void; onMove: (id: string, day: string, prev: string | null) => void; nowLabel?: string | null;
}) {
  const byDay = groupWeek(jobs, days.map((d) => d.day));
  const unbooked = unbookedJobs(open);
  const [over, setOver] = useState<string | null>(null);
  const prevOf = (id: string) => jobs.find((x) => x.id === id)?.scheduled_for ?? null;

  const card = (j: AgendaJob, booked: boolean) => (
    <div key={j.id} draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", j.id); e.dataTransfer.effectAllowed = "move"; }}
      className="rounded-2xl border border-slate-200 bg-white text-left shadow-sm dark:border-white/10 dark:bg-card" style={{ borderLeft: `4px solid ${TYPE_EDGE[String(j.job_type || "")] || "#94A3B8"}` }}
      data-testid={booked ? "agenda-job" : "agenda-unbooked"}>
      <button type="button" onClick={() => onOpen(j.id)} className="block min-h-11 w-full px-3 py-2 text-left">
        {booked && j.scheduled_for && <div className="text-xs font-semibold tabular-nums text-slate-500">{jhbTimeOf(j.scheduled_for)}</div>}
        <div className="break-words text-[14px] font-semibold leading-tight">{j.title || "Job"}</div>
        <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
          <span className="min-w-0 flex-1 truncate">{j.place || ""}</span>
          {j.assignee && <span title={j.assignee} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#29A9E1] text-[11px] font-bold text-[#2B3138] dark:bg-[#136386] dark:text-white">{initials(j.assignee)}</span>}
        </div>
      </button>
      {!booked && (
        <label className="flex min-h-11 items-center gap-2 border-t border-slate-100 px-3 text-xs text-slate-500 dark:border-white/10">
          Book on
          <select className="min-h-9 flex-1 rounded-lg border bg-background px-2 text-[13px]" value="" aria-label={`Book ${j.title || "job"} on a day`}
            onChange={(e) => { if (e.target.value) onMove(j.id, e.target.value, null); }}>
            <option value="">Pick a day</option>
            {days.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
          </select>
        </label>
      )}
    </div>
  );

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_260px]" data-testid="week-agenda">
      <div className="min-w-0 overflow-x-auto pb-2">
        <div className="grid gap-3 md:min-w-[1050px] md:grid-cols-7">
          {days.map((d) => {
            const list = byDay[d.day] || [];
            const isToday = d.day === today;
            return (
              <section key={d.day} data-agenda-day={d.day}
                onDragOver={(e) => { e.preventDefault(); setOver(d.day); }} onDragLeave={() => setOver((o) => (o === d.day ? null : o))}
                onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/plain"); if (id) onMove(id, d.day, prevOf(id)); }}
                className={cn("min-w-0 rounded-[20px] border p-2", isToday ? "border-[#29A9E1] bg-sky-50/70 dark:bg-sky-500/10" : "border-slate-200 bg-white/60 dark:border-white/10 dark:bg-white/5", over === d.day && "ring-2 ring-[#29A9E1]")}>
                <header className="flex items-center justify-between px-1 pb-2">
                  <span className={cn("text-[13px] font-semibold", isToday && "text-[#157098]")}>{d.label}</span>
                  <span className="text-xs text-slate-500">{isToday && nowLabel ? `Now ${nowLabel}` : list.length || ""}</span>
                </header>
                <div className="space-y-2">
                  {list.map((j) => card(j, true))}
                  {list.length === 0 && <p className="px-1 py-3 text-center text-xs text-slate-400">Nothing booked</p>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <aside className="min-w-0 space-y-2" data-testid="agenda-unbooked-list">
        <div className="flex items-baseline justify-between px-1">
          <h3 className="text-[15px] font-semibold">Not booked yet</h3>
          <span className="text-xs text-slate-500">{unbooked.length}</span>
        </div>
        {unbooked.length ? <p className="px-1 text-xs text-slate-500">Drag onto a day, or pick a day.</p> : null}
        {unbooked.map((j) => card(j, false))}
        {unbooked.length === 0 && <EmptyState compact title="Everything is booked" why="Open jobs without a date show here." />}
      </aside>
    </div>
  );
}
