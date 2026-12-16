import { useEffect, useState } from "react";
import { Check, Camera, Package } from "lucide-react";
import { cn } from "@/lib/utils";
import { ONSITE_KEY, onSiteSteps, readOnSiteTicks, type OnSiteKey } from "@/lib/techOnSite";

/**
 * Design 08, phone first: five big on-site steps, then one Finish job button.
 * Start job and Finish job call the page's existing handlers (tech_set_job_status / JobCompletionSheet).
 */
export default function TechOnSitePanel({ jobId, status, packed, packTotal, notes, onStart, onFinish, startDisabled, finishDisabled, blockedReason }: {
  jobId: string; status: string | null; packed: number; packTotal: number; notes?: string | null;
  onStart: (() => void) | null; onFinish: (() => void) | null; startDisabled?: boolean; finishDisabled?: boolean; blockedReason?: string | null;
}) {
  const [ticks, setTicks] = useState<Partial<Record<OnSiteKey, boolean>>>({});
  useEffect(() => { try { setTicks(readOnSiteTicks(localStorage.getItem(ONSITE_KEY(jobId)))); } catch { setTicks({}); } }, [jobId]);
  const tick = (k: OnSiteKey) => setTicks((t) => {
    const next = { ...t, [k]: !t[k] };
    try { localStorage.setItem(ONSITE_KEY(jobId), JSON.stringify(next)); } catch { /* private mode: ticks stay for this visit */ }
    return next;
  });
  const steps = onSiteSteps({ status, packed, packTotal, ticks });
  const done = steps.filter((s) => s.done).length;
  const finished = String(status || "") === "completed";
  const started = steps[0].done;

  return (
    <section className="rounded-[20px] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-card" data-testid="tech-onsite">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-semibold">On site</h2>
        <span className="text-[13px] text-slate-500">{done} of {steps.length} done</span>
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map((s) => {
          const action = s.key === "arrived" && !s.done && onStart ? onStart
            : s.local && !finished ? () => tick(s.key)
            : s.key === "materials" ? () => document.getElementById("log-parts")?.scrollIntoView({ behavior: "smooth", block: "start" })
            : null;
          return (
            <li key={s.key}>
              <button type="button" onClick={action ?? undefined} disabled={!action || (s.key === "arrived" && startDisabled)} aria-pressed={s.local ? s.done : undefined}
                data-testid={`onsite-step-${s.key}`}
                className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left disabled:cursor-default",
                  s.done ? "border-sky-200 bg-sky-50 dark:border-sky-400/20 dark:bg-sky-500/10" : "border-slate-200 bg-white dark:border-white/10 dark:bg-transparent")}>
                <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2", s.done ? "border-[#29A9E1] bg-[#29A9E1] text-[#2B3138] dark:bg-[#136386] dark:text-white" : "border-slate-300")}>
                  {s.done && <Check className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{s.label}</span>
                  <span className="block text-[13px] text-slate-500">{s.hint}</span>
                </span>
                {s.key === "arrived" && !s.done && onStart && <span className="rounded-full bg-[#C2410C] px-3 py-1.5 text-[13px] font-semibold text-white">Start job</span>}
                {s.key === "materials" && !s.done && <Package className="h-5 w-5 text-slate-400" />}
                {s.key === "signoff" && !s.done && <Camera className="h-5 w-5 text-slate-400" />}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-slate-500">Work done and Tested ticks stay on this device.</p>
      {notes && (
        <div className="mt-4 rounded-2xl bg-slate-50 p-3 dark:bg-white/5" data-testid="onsite-office-notes">
          <div className="text-[13px] font-semibold text-slate-600 dark:text-slate-300">Notes from the office</div>
          <p className="mt-1 whitespace-pre-wrap break-words text-[14px]">{notes}</p>
        </div>
      )}
      {blockedReason && !finished && <p className="mt-3 rounded-xl bg-amber-50 p-2 text-[13px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{blockedReason}</p>}
      {!finished && onFinish && (
        <div className="sticky bottom-20 z-10 mt-4 lg:static">
          <button type="button" onClick={onFinish} disabled={finishDisabled} data-testid="onsite-finish"
            className="flex min-h-14 w-full items-center justify-center rounded-full bg-[#C2410C] px-5 text-[16px] font-semibold text-white shadow-lg disabled:opacity-50">
            Finish job
          </button>
          <p className="mt-1 text-center text-xs text-slate-500">Adds after photos and sign-off. The office checks the job and sends the invoice.</p>
        </div>
      )}
    </section>
  );
}
