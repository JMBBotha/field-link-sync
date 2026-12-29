import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { toast, undoToast } from "@/components/ui/sonner";
import { Popover, PopoverContent, PopoverAnchor } from "@/components/ui/popover";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  SITE_STAGES, SITE_PROGRESS_STEP, deriveSiteProgress, readOverrides, writeOverridesLabel, withOverrides,
  markStageDone, bookStage, resetStage, stepWritesFor, shortStageDate,
  type SiteOverrides, type SiteProgressInput, type SiteStageKey, type StepLike,
} from "@/lib/siteProgress";

const STAGE_LABELS: Record<string, { label: string; sort: number }> = {
  first_fit: { label: "First fit (sleeves & drains)", sort: 0 },
  piping: { label: "Install piping", sort: 1 },
  units: { label: "Install units", sort: 2 },
  commissioning: { label: "Commissioning", sort: 3 },
};

const PILL_TONE = {
  done: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  booked: "border-[#29A9E1]/60 bg-[#29A9E1]/10 text-[#0F5F86] shadow-[inset_3px_0_0_#29A9E1] dark:text-sky-200",
  pending: "border-black/5 bg-black/[0.04] text-muted-foreground dark:border-white/10 dark:bg-white/[0.04]",
} as const;

const SUMMARY_TONE = {
  done: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  active: "bg-[#29A9E1]/15 text-[#0F5F86] dark:text-sky-200",
  pending: "bg-black/[0.05] text-muted-foreground dark:bg-white/[0.06]",
} as const;

export interface SiteProgressBlockProps extends SiteProgressInput {
  houseId?: string | null;
  companyId?: string | null;
  /** Opens the existing installation booking editor for this house's job. */
  onBookSlot?: (stage: SiteStageKey) => void;
  /** Harness / preview: keep changes on screen only, never write. */
  preview?: boolean;
  compact?: boolean;
  className?: string;
}

async function persist(houseId: string, companyId: string | null | undefined, steps: StepLike[], overrides: SiteOverrides) {
  const db = supabase as any;
  const progress = deriveSiteProgress({ steps: withOverrides(steps, overrides) });
  const writes = stepWritesFor(overrides, progress);
  const label = writeOverridesLabel(overrides);
  const hidden = steps.find((s) => s.step_key === SITE_PROGRESS_STEP);
  if (hidden?.id) {
    const r = await db.from("project_house_steps").update({ label, done: false }).eq("id", hidden.id);
    if (r.error) throw r.error;
  } else {
    const r = await db.from("project_house_steps").insert({ house_id: houseId, company_id: companyId ?? undefined, step_key: SITE_PROGRESS_STEP, label, rate: 0, sort_order: 99, done: false });
    if (r.error) throw r.error;
  }
  for (const key of writes.done) {
    const row = steps.find((s) => s.step_key === key);
    if (row?.done) continue;
    const r = row?.id
      ? await db.from("project_house_steps").update({ done: true }).eq("id", row.id)
      : await db.from("project_house_steps").insert({ house_id: houseId, company_id: companyId ?? undefined, step_key: key, label: STAGE_LABELS[key].label, rate: 0, sort_order: STAGE_LABELS[key].sort, done: true });
    if (r.error) throw r.error;
  }
  for (const key of writes.undone) {
    const row = steps.find((s) => s.step_key === key);
    if (row?.id && row.done) {
      const r = await db.from("project_house_steps").update({ done: false }).eq("id", row.id);
      if (r.error) throw r.error;
    }
  }
}

export function SiteProgressBlock({ houseId, companyId, steps, total, paid, balance, jobDone, installAt, status, onBookSlot, preview, compact, className }: SiteProgressBlockProps) {
  const isMobile = useIsMobile();
  const [localSteps, setLocalSteps] = useState<StepLike[] | null>(null);
  const [open, setOpen] = useState<SiteStageKey | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setLocalSteps(null); }, [steps]);
  const current = localSteps ?? (steps || []);
  const progress = useMemo(() => deriveSiteProgress({ steps: current, total, paid, balance, jobDone, installAt, status }), [current, total, paid, balance, jobDone, installAt, status]);
  const overrides = readOverrides(current);

  /** Tell mounted house/invoice views to re-read. Avoids needing a QueryClient here (house cards render in tests without one). */
  const refresh = () => { window.dispatchEvent(new CustomEvent("site-progress-saved")); };

  const apply = async (next: SiteOverrides, message: string, undoable: boolean) => {
    const before = current;
    const beforeOverrides = overrides;
    setLocalSteps(withOverrides(current, next));
    setOpen(null);
    if (!preview && houseId) {
      setBusy(true);
      try { await persist(houseId, companyId, current, next); refresh(); }
      catch (e: any) { setLocalSteps(before); toast.error(e?.message || "Could not save site progress"); setBusy(false); return; }
      setBusy(false);
    }
    if (undoable) undoToast(message, () => { void apply(beforeOverrides, "Site progress restored", false).then(() => setLocalSteps(preview || !houseId ? withOverrides(before, beforeOverrides) : null)); });
    else toast.success(message);
  };

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
  const stageMeta = open ? SITE_STAGES.find((s) => s.key === open)! : null;
  const stageNow = open ? progress.stages.find((s) => s.key === open)! : null;

  const actions = stageMeta && stageNow && (
    <div className="flex flex-col gap-2" data-testid="site-stage-actions">
      {stageNow.state !== "done" && (
        <button type="button" disabled={busy} data-testid="site-stage-mark-done" onClick={() => apply(markStageDone(overrides, stageMeta.key, today), `${stageMeta.label} marked done`, true)}
          className="flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-left text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          <Check className="h-4 w-4" /> Mark done
          {stageMeta.n > 1 && <span className="ml-auto whitespace-nowrap text-xs font-medium opacity-90">also completes {stageMeta.n === 2 ? "Piping" : "Piping + Units"}</span>}
        </button>)}
      {stageNow.state !== "done" && (
        <button type="button" disabled={busy} data-testid="site-stage-book" onClick={() => {
          setOpen(null);
          if (onBookSlot) onBookSlot(stageMeta.key);
          else window.location.assign("/admin/schedule");
        }}
          className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[#29A9E1] bg-[#29A9E1]/10 px-4 text-left text-sm font-semibold text-[#0F5F86] hover:bg-[#29A9E1]/20 dark:text-sky-200">
          <CalendarDays className="h-4 w-4" /> Book slot
        </button>)}
      {stageNow.state !== "pending" && (
        <button type="button" disabled={busy} data-testid="site-stage-reset" onClick={() => apply(resetStage(overrides, stageMeta.key), `${stageMeta.label} reset`, true)}
          className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-black/10 bg-white px-4 text-left text-sm font-semibold text-foreground hover:bg-black/[0.03] dark:border-white/10 dark:bg-white/[0.04]">
          Undo / Reset
        </button>)}
    </div>
  );

  const title = stageMeta ? `${stageMeta.n}. ${stageMeta.label} · ${stageMeta.hint}` : "";

  return (
    <div data-testid="site-progress" data-done={progress.doneCount} className={cn("rounded-xl border border-black/5 bg-white/70 p-2.5 dark:border-white/10 dark:bg-[#080D16]/70", className)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="whitespace-nowrap text-caption font-semibold uppercase tracking-wide text-muted-foreground sm:text-caption">Site progress</span>
        <span data-testid="site-progress-summary" data-tone={progress.tone} className={cn("whitespace-nowrap rounded-full px-1.5 py-0.5 text-caption font-semibold sm:px-2 sm:text-caption", SUMMARY_TONE[progress.tone])}>{progress.summary}</span>
      </div>
      <ProportionalDataBar className="mt-1.5 [&_.fl-bar-readout]:hidden" percent={progress.percent} label="" ariaLabel={`Site progress ${progress.doneCount} of 3 stages done`} accent={progress.tone === "active" ? "active" : null} />
      <div className={cn("mt-2 grid grid-cols-3 gap-1.5", compact && "gap-1")}>
        {SITE_STAGES.map((s, i) => {
          const st = progress.stages[i];
          const when = shortStageDate(st.date);
          const sub = st.state === "done" ? (when || "Done") : st.state === "booked" ? (when || "Booked") : "Pending";
          return (
            <button key={s.key} type="button" data-testid={`site-stage-${s.key}`} data-state={st.state} aria-label={`${s.n}. ${s.label}: ${sub}`}
              onClick={(e) => { e.stopPropagation(); setOpen(s.key); }}
              className={cn("flex min-h-11 min-w-0 flex-col overflow-hidden items-start justify-center rounded-lg border px-1.5 py-1 text-left transition focus:outline-none focus:ring-2 focus:ring-[#29A9E1]", PILL_TONE[st.state], compact && "px-0.5")}>
              {compact
                  ? <span className="w-full text-caption font-semibold leading-tight tracking-tight"><span className="block opacity-80">{s.n}.</span><span className="block text-caption">{s.label}</span></span>
                  : <span className="w-full whitespace-nowrap text-caption font-semibold leading-tight">{s.n}. {s.label}</span>}
              <span className={cn("flex w-full items-center gap-1 whitespace-nowrap text-caption leading-tight opacity-90", compact && "text-caption")}>
                {st.state === "done" && <Check className="h-3 w-3 shrink-0" aria-hidden />}
                {st.state === "booked" && <span className="h-2 w-2 shrink-0 rounded-full bg-[#29A9E1]" aria-hidden />}
                <span className="truncate">{sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      {open && !isMobile && (
        <Popover open onOpenChange={(o) => !o && setOpen(null)}>
          <PopoverAnchor asChild><span className="block h-0" /></PopoverAnchor>
          <PopoverContent align="center" className="w-80 rounded-2xl p-3" data-testid="site-stage-popover">
            <p className="mb-2 text-sm font-semibold">{title}</p>
            {actions}
          </PopoverContent>
        </Popover>
      )}
      {isMobile && (
        <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
          <DrawerContent data-testid="site-stage-sheet">
            <DrawerHeader className="text-left"><DrawerTitle>{title}</DrawerTitle></DrawerHeader>
            <div className="px-4 pb-6">{actions}</div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}

export default SiteProgressBlock;

/** Small synced badge wording for the top of a house card. */
export function siteBadgeClass(tone: "done" | "active" | "pending"): string {
  return tone === "done" ? "bg-emerald-600 text-white" : tone === "active" ? "bg-[#29A9E1] text-white" : "bg-slate-400 text-white";
}
