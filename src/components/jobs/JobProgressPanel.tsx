import { Check } from "lucide-react";
import { ProgressRing } from "@/components/shared/ProgressRing";
import { cn } from "@/lib/utils";
import { NEXT_STEP_TEXT, jobProgress, type JobStep } from "@/lib/jobProgress";

const when = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short" });
};

/** Design 07: step strip, progress ring, next step and one "Mark step done" button (existing status change only). */
export default function JobProgressPanel({ steps, onMarkDone, busy, markLabel }: {
  steps: JobStep[]; onMarkDone: (() => void) | null; busy?: boolean; markLabel?: string;
}) {
  const p = jobProgress(steps);
  return (
    <section className="rounded-[20px] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-card sm:p-5" data-testid="job-progress">
      {/* Step strip: full on tablet, a compact bar on phone. */}
      <ol className="hidden gap-1 sm:grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Job steps">
        {steps.map((s) => (
          <li key={s.key} className="min-w-0" aria-current={s.current ? "step" : undefined}>
            <div className={cn("h-1.5 rounded-full", s.done ? "bg-[#29A9E1]" : s.current ? "bg-sky-300" : "bg-slate-200 dark:bg-white/10")} />
            <div className={cn("mt-1.5 truncate text-[13px] font-semibold", s.done || s.current ? "text-slate-800 dark:text-slate-100" : "text-slate-400")}>{s.label}</div>
            <div className="truncate text-xs text-slate-500">{s.current ? "Now" : s.done ? when(s.at) || "Done" : ""}</div>
          </li>
        ))}
      </ol>
      <div className="sm:hidden" aria-hidden>
        <div className="flex gap-1">{steps.map((s) => <div key={s.key} className={cn("h-1.5 flex-1 rounded-full", s.done ? "bg-[#29A9E1]" : s.current ? "bg-sky-300" : "bg-slate-200 dark:bg-white/10")} />)}</div>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <ProgressRing percent={(p.done / p.total) * 100} size={64} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-slate-500">{p.done} of {p.total} steps done{p.next ? " · next step" : ""}</div>
          <div className="text-[20px] font-semibold leading-tight text-slate-900 dark:text-white">{p.next ? NEXT_STEP_TEXT[p.next.key] : "All steps done"}</div>
        </div>
      </div>

      <ul className="mt-4 space-y-1" data-testid="job-checklist">
        {steps.map((s) => (
          <li key={s.key} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-2", s.current && "bg-sky-50 dark:bg-sky-500/10")}>
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border", s.done ? "border-[#29A9E1] bg-[#29A9E1] text-[#2B3138] dark:bg-[#136386] dark:text-white" : "border-slate-300")}>{s.done && <Check className="h-4 w-4" />}</span>
            <span className={cn("min-w-0 flex-1 text-[14px]", s.done && "text-slate-400 line-through")}>{s.label}</span>
            {s.current && <span className="rounded-md bg-[#F5C400] px-2 py-0.5 text-xs font-semibold text-[#2B3138] dark:bg-[#136386] dark:text-white">Now</span>}
            {!s.wired && !s.done && <span className="text-xs text-slate-400">Set elsewhere</span>}
          </li>
        ))}
      </ul>

      {onMarkDone && (
        <button type="button" onClick={onMarkDone} disabled={busy} data-testid="job-mark-step-done"
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#C2410C] px-5 text-[15px] font-semibold text-white disabled:opacity-60 sm:w-auto">
          {markLabel || "Mark step done"}
        </button>
      )}
    </section>
  );
}
