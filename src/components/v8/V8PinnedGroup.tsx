import { useContext, useEffect, useMemo, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { Briefcase, User, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePins } from "@/hooks/usePins";
import { pinHref } from "@/lib/pins";
import { pinLabelsFrom } from "@/lib/pinLabels";

/** Design 03 (16 Dec 2026): Pinned jobs and clients under the menu groups. Uses the existing row sizes (v8-sub). */
export function V8PinnedGroup({ go, pathname }: { go: (path: string) => void; pathname: string }) {
  const { pins, toggle } = usePins();
  // Read-only look at rows already loaded. Without a query client (tests, harnesses) labels fall back to "Pinned job/client".
  const qc = useContext(QueryClientContext);
  const [tick, setTick] = useState(0);
  const hasPins = pins.length > 0;
  useEffect(() => (qc && hasPins ? qc.getQueryCache().subscribe((e) => { if (e.type === "updated") setTick((t) => (t + 1) % 1_000_000); }) : undefined), [qc, hasPins]);
  const labels = useMemo(() => pinLabelsFrom(qc ? qc.getQueryCache().getAll().map((q) => q.state.data) : [], pins), [qc, pins, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (pins.length === 0) return null;
  return (
    <div data-testid="v8-pinned" className="pb-1">
      <div className="v8-more-label">Pinned</div>
      {pins.map((p) => {
        const href = pinHref(p);
        const Icon = p.kind === "job" ? Briefcase : User;
        const label = labels[`${p.kind}:${p.id}`];
        return (
          <div key={p.kind + p.id} className="group relative">
            <button type="button" onClick={() => go(href)} className={cn("v8-sub v8-subrow w-full", pathname === href && "is-active")} style={{ paddingRight: 40 }} data-testid="v8-pinned-item">
              <Icon className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate text-left">{label}</span>
            </button>
            <button type="button" aria-label={`Unpin ${label}`} onClick={() => toggle(p.kind, p.id)}
              className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg opacity-70 hover:bg-white/15 hover:opacity-100 focus-visible:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
