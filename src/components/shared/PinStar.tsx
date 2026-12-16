import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePins } from "@/hooks/usePins";
import type { PinKind } from "@/lib/pins";

/** Star that pins a job or client to the sidebar. Saves the id in this browser only. 44px tap target. */
export function PinStar({ kind, id, className }: { kind: PinKind; id: string; className?: string }) {
  const { has, toggle } = usePins();
  const on = has(kind, id);
  const what = kind === "job" ? "job" : "client";
  return (
    <button type="button" data-testid={`pin-${kind}`} aria-pressed={on} aria-label={on ? `Unpin this ${what}` : `Pin this ${what} to the menu`}
      title={on ? "Pinned to the menu" : "Pin to the menu"}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggle(kind, id); }}
      className={cn("inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10", on && "text-[#F5C400]", className)}>
      <Star className="h-5 w-5" fill={on ? "currentColor" : "none"} strokeWidth={1.75} />
    </button>
  );
}
