import { RefreshCw, WifiOff } from "lucide-react";
import { emptyActionClass } from "@/components/shared/EmptyState";
import { LOAD_ERROR, OFFLINE_RECONNECT } from "@/lib/offlineCopy";

/** Design 13: a skeleton in the shape of a job card (icon, title, ring, next step). */
export function JobCardShapeSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" data-testid="job-cards-loading" aria-busy="true" aria-label="Loading jobs">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="animate-pulse rounded-[20px] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-card">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-slate-200 dark:bg-white/10" />
            <div className="flex-1 space-y-2"><div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-white/10" /><div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-white/5" /></div>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-white/5">
            <div className="h-12 w-12 rounded-full border-[6px] border-slate-200 dark:border-white/10" />
            <div className="flex-1 space-y-2"><div className="h-3 w-1/4 rounded bg-slate-200 dark:bg-white/10" /><div className="h-4 w-1/2 rounded bg-slate-200 dark:bg-white/10" /></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Design 13: plain error with Try again. Offline gets the honest reconnect wording. */
export function LoadError({ onRetry, offline, title = LOAD_ERROR.title, why = LOAD_ERROR.why }: { onRetry?: () => void; offline?: boolean; title?: string; why?: string }) {
  return (
    <div role="alert" data-testid={offline ? "load-offline" : "load-error"} className="rounded-[20px] border border-slate-200 bg-white px-4 py-8 text-center dark:border-white/10 dark:bg-card">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-500/10">{offline ? <WifiOff className="h-5 w-5" /> : <RefreshCw className="h-5 w-5" />}</div>
      <p className="text-[15px] font-semibold">{offline ? "You're offline" : title}</p>
      <p className="mx-auto mt-1 max-w-sm text-[13px] text-slate-500">{offline ? OFFLINE_RECONNECT : why}</p>
      {onRetry && <button type="button" onClick={onRetry} className={emptyActionClass + " mt-4 bg-white text-[#14324d] ring-1 ring-slate-200"}>Try again</button>}
    </div>
  );
}
