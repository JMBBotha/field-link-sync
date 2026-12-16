/**
 * Tech on-site checklist (design 08, 16 Dec 2026). Five steps from what the job sheet already knows.
 * Arrived = job started (existing tech_set_job_status). Materials = every packing-list line ticked (existing local ticks).
 * Installed and Tested have no database field: they are ticks kept on this device only, like the packing list.
 * Photos and sign-off = the existing completion flow (JobCompletionSheet), done when the job is completed.
 */
export type OnSiteKey = "arrived" | "materials" | "installed" | "tested" | "signoff";
export type OnSiteStep = { key: OnSiteKey; label: string; hint: string; done: boolean; local: boolean };

export const ONSITE_KEY = (jobId: string) => `fls.onsite.v1.${jobId}`;

export function onSiteSteps(o: { status: string | null; packed: number; packTotal: number; ticks: Partial<Record<OnSiteKey, boolean>> }): OnSiteStep[] {
  const s = String(o.status || "").toLowerCase();
  const started = s === "in_progress" || s === "completed";
  const finished = s === "completed";
  const noMaterials = o.packTotal === 0;
  return [
    { key: "arrived", label: "Arrived on site", hint: started ? "Job started" : "Tap Start job when you arrive", done: started, local: false },
    { key: "materials", label: "Materials checked", hint: noMaterials ? "No materials on this job's quote" : `${o.packed} of ${o.packTotal} packed`, done: noMaterials || o.packed >= o.packTotal, local: false },
    { key: "installed", label: "Work done", hint: "Units installed or serviced", done: finished || !!o.ticks.installed, local: true },
    { key: "tested", label: "Tested and running", hint: "Pressure test or run test", done: finished || !!o.ticks.tested, local: true },
    { key: "signoff", label: "Photos and sign-off", hint: "Done in Finish job", done: finished, local: false },
  ];
}

export function readOnSiteTicks(raw: string | null): Partial<Record<OnSiteKey, boolean>> {
  try {
    const v = JSON.parse(raw || "{}");
    return { installed: v?.installed === true, tested: v?.tested === true };
  } catch { return {}; }
}
