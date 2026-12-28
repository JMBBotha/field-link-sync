/** 3-stage project site progress: Piping (first fit) -> Units (install) -> Commission (test & handover).
 *  Pure derivation + cascade rules. Persistence reuses project_house_steps (no migration):
 *  - Done ticks live on the existing steps (first_fit / piping, units, commissioning).
 *  - Booked dates and explicit "reset" overrides live in one hidden step row per house,
 *    step_key "site_progress", kept done=false so status rules never count it. Its label holds JSON. */

export type SiteStageKey = "piping" | "units" | "commission";
export type SiteStageState = "done" | "booked" | "pending";

export const SITE_STAGES: { key: SiteStageKey; n: number; label: string; hint: string; stepKeys: string[] }[] = [
  { key: "piping", n: 1, label: "Piping", hint: "First fit", stepKeys: ["first_fit", "piping"] },
  { key: "units", n: 2, label: "Units", hint: "Install", stepKeys: ["units"] },
  { key: "commission", n: 3, label: "Commission", hint: "Test & handover", stepKeys: ["commissioning"] },
];

export const SITE_PROGRESS_STEP = "site_progress";
const LABEL_PREFIX = "Site progress ";

export interface StepLike { id?: string; step_key: string; label?: string | null; done: boolean; done_at?: string | null }

export type StageOverride = { state: "booked" | "pending" | "done"; date?: string | null };
export type SiteOverrides = Partial<Record<SiteStageKey, StageOverride>>;

export interface SiteStage { key: SiteStageKey; state: SiteStageState; date: string | null; explicit: boolean }
export interface SiteProgress {
  stages: SiteStage[];
  doneCount: number;
  percent: number;
  summary: string;
  tone: "done" | "active" | "pending";
  /** Short wording for the top house-card badge. */
  badge: string;
}

export interface SiteProgressInput {
  steps?: StepLike[] | null;
  total?: number | null;
  paid?: number | null;
  balance?: number | null;
  /** Job completion date, when the linked job is marked complete. */
  jobDone?: string | null;
  /** Linked job installation booking (date-time). */
  installAt?: string | null;
  status?: string | null;
}

const num = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

export function isSiteProgressStep(s: { step_key: string }): boolean {
  return s.step_key === SITE_PROGRESS_STEP;
}

/** Steps as the rest of the app should see them (without the hidden override row). */
export function visibleSteps<T extends { step_key: string }>(steps: T[] | null | undefined): T[] {
  return (steps || []).filter((s) => !isSiteProgressStep(s));
}

export function readOverrides(steps: StepLike[] | null | undefined): SiteOverrides {
  const row = (steps || []).find(isSiteProgressStep);
  const label = row?.label || "";
  if (!label.startsWith(LABEL_PREFIX)) return {};
  try {
    const parsed = JSON.parse(label.slice(LABEL_PREFIX.length));
    const out: SiteOverrides = {};
    for (const s of SITE_STAGES) {
      const o = parsed?.[s.key];
      if (o && ["booked", "pending", "done"].includes(o.state)) out[s.key] = { state: o.state, date: o.date ?? null };
    }
    return out;
  } catch {
    return {};
  }
}

export function writeOverridesLabel(overrides: SiteOverrides): string {
  const clean: SiteOverrides = {};
  for (const s of SITE_STAGES) if (overrides[s.key]) clean[s.key] = overrides[s.key];
  return LABEL_PREFIX + JSON.stringify(clean);
}

/** Final / Claim 2 received, only retention left, or fully paid. */
export function finalClaimReceived(i: Pick<SiteProgressInput, "total" | "paid" | "balance" | "status">): boolean {
  const st = (i.status || "").toLowerCase();
  if (st === "void" || st === "cancelled") return false;
  const total = num(i.total);
  const paid = num(i.paid);
  const left = i.balance == null ? num(total - paid) : num(i.balance);
  if (total <= 0 || paid <= 0) return false;
  if (left <= 0.005 || st === "paid") return true;
  // Compare in cents so an exact 50% deposit (e.g. R 38 213,40 of R 76 426,79) never counts as Claim 2.
  if (Math.round(paid * 100) > Math.round(total * 50) + 1) return true;
  return false;
}

function stepDone(steps: StepLike[], keys: string[]): StepLike | undefined {
  return steps.find((s) => keys.includes(s.step_key) && s.done);
}

export function deriveSiteProgress(input: SiteProgressInput): SiteProgress {
  const steps = visibleSteps(input.steps);
  const overrides = readOverrides(input.steps);
  const allPaidDone = finalClaimReceived(input) || !!input.jobDone;
  const tickDone = SITE_STAGES.map((s) => stepDone(steps, s.stepKeys));
  const impliedByLaterTick = [!!(tickDone[1] || tickDone[2]), !!tickDone[2], false];

  const stages: SiteStage[] = SITE_STAGES.map((s, i) => {
    const o = overrides[s.key];
    if (o?.state === "pending") return { key: s.key, state: "pending", date: null, explicit: true };
    if (o?.state === "done") return { key: s.key, state: "done", date: o.date ?? tickDone[i]?.done_at ?? null, explicit: true };
    if (tickDone[i]) return { key: s.key, state: "done", date: tickDone[i]!.done_at ?? null, explicit: true };
    if (allPaidDone || impliedByLaterTick[i]) return { key: s.key, state: "done", date: i === 2 ? input.jobDone ?? null : null, explicit: false };
    if (o?.state === "booked") return { key: s.key, state: "booked", date: o.date ?? null, explicit: true };
    if (s.key === "units" && input.installAt) return { key: s.key, state: "booked", date: input.installAt, explicit: false };
    return { key: s.key, state: "pending", date: null, explicit: false };
  });

  for (let i = 1; i < stages.length; i++) {
    if (stages[i].state === "done") {
      for (let j = 0; j < i; j++) {
        if (stages[j].state !== "done" && overrides[stages[j].key]?.state !== "pending") stages[j] = { ...stages[j], state: "done" };
      }
    }
  }

  const doneCount = stages.filter((s) => s.state === "done").length;
  const percent = Math.round((doneCount / 3) * 100);
  let summary: string;
  let badge: string;
  let tone: SiteProgress["tone"];
  if (doneCount === 3) { summary = "3/3 · Commissioned"; badge = "Commissioned"; tone = "done"; }
  else if (doneCount === 2) { summary = "2/3 · Units done"; badge = "Units done"; tone = "done"; }
  else if (doneCount === 1) { summary = "1/3 · Piping done"; badge = "Piping done"; tone = "done"; }
  else { summary = "0/3 · Not started"; badge = "Not started"; tone = "pending"; }
  if (doneCount < 3) {
    const booked = stages.find((s) => s.state === "booked");
    if (booked) {
      const name = SITE_STAGES.find((s) => s.key === booked.key)!.label;
      summary = `${doneCount}/3 · ${name} booked`;
      if (doneCount === 0) badge = `${name} booked`;
      tone = "active";
    }
  }
  return { stages, doneCount, percent, summary, tone, badge };
}

const idx = (k: SiteStageKey) => SITE_STAGES.findIndex((s) => s.key === k);

/** Mark done: this stage and every earlier stage become done (1 tap finishes a house from Commission). */
export function markStageDone(overrides: SiteOverrides, key: SiteStageKey, date: string | null = null): SiteOverrides {
  const next: SiteOverrides = { ...overrides };
  const i = idx(key);
  SITE_STAGES.forEach((s, j) => {
    if (j < i) next[s.key] = { state: "done", date: next[s.key]?.state === "done" ? next[s.key]?.date ?? null : null };
    if (j === i) next[s.key] = { state: "done", date };
  });
  return next;
}

export function bookStage(overrides: SiteOverrides, key: SiteStageKey, date: string | null): SiteOverrides {
  return { ...overrides, [key]: { state: "booked", date } };
}

/** Undo / Reset: this stage and every later stage go back to pending (explicit, so the payment fallback won't re-fill them). */
export function resetStage(overrides: SiteOverrides, key: SiteStageKey): SiteOverrides {
  const next: SiteOverrides = { ...overrides };
  const i = idx(key);
  SITE_STAGES.forEach((s, j) => { if (j >= i) next[s.key] = { state: "pending", date: null }; });
  return next;
}

/** Which real step keys become done / not done for a set of overrides. */
export function stepWritesFor(overrides: SiteOverrides, progress: SiteProgress): { done: string[]; undone: string[] } {
  const done: string[] = [];
  const undone: string[] = [];
  SITE_STAGES.forEach((s, i) => {
    const st = progress.stages[i].state;
    if (st === "done" && overrides[s.key]?.state === "done") done.push(...s.stepKeys);
    else if (overrides[s.key]?.state === "pending") undone.push(...s.stepKeys);
  });
  return { done, undone };
}

export function shortStageDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00+02:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" });
}

/** Apply overrides on top of steps, as the saved hidden row would. */
export function withOverrides<T extends StepLike>(steps: T[] | null | undefined, overrides: SiteOverrides): StepLike[] {
  const rest = visibleSteps(steps);
  return [...rest, { step_key: SITE_PROGRESS_STEP, label: writeOverridesLabel(overrides), done: false }];
}
