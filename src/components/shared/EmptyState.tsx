import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Design 06: an empty list says why it is empty and offers the next action. */
export default function EmptyState({ icon, title, why, action, compact, className, testId }: {
  icon?: ReactNode; title: string; why?: string | null; action?: ReactNode; compact?: boolean; className?: string; testId?: string;
}) {
  return (
    <div data-testid={testId} role="status"
      className={cn("rounded-[20px] border border-dashed border-slate-300 bg-white/60 text-center dark:border-white/15 dark:bg-white/5", compact ? "p-3" : "px-4 py-8", className)}>
      {icon && <div className={cn("mx-auto flex items-center justify-center rounded-full bg-sky-50 text-[#1E6FBF] dark:bg-sky-500/10", compact ? "mb-1 h-8 w-8" : "mb-3 h-11 w-11")}>{icon}</div>}
      <p className={cn("font-semibold text-slate-800 dark:text-slate-100", compact ? "text-[13px]" : "text-[15px]")}>{title}</p>
      {why && <p className={cn("mx-auto mt-1 max-w-sm text-slate-500 dark:text-slate-400", compact ? "text-xs" : "text-[13px]")}>{why}</p>}
      {action && <div className={cn("flex flex-wrap justify-center gap-2", compact ? "mt-2" : "mt-4")}>{action}</div>}
    </div>
  );
}

export const emptyActionClass = "inline-flex min-h-11 items-center justify-center rounded-full px-5 text-[14px] font-semibold";
