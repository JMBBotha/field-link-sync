import { completionBlockedByUnitDocs, houseStepNeedsUnitDocs, jobNeedsUnitDocs } from "@/lib/unitDocGate";
import { loadUnitDocGate } from "@/lib/unitDocGateLoad";

export async function jobCompletionNeedsGate(opts: {
  companyId: string;
  job: { id: string; job_type?: string | null; quote_id?: string | null; project_house_id?: string | null };
}): Promise<boolean> {
  if (!jobNeedsUnitDocs(opts.job)) return false;
  try {
    const gate = await loadUnitDocGate({
      companyId: opts.companyId,
      jobId: opts.job.id,
      quoteId: opts.job.quote_id,
      projectHouseId: opts.job.project_house_id,
    });
    return completionBlockedByUnitDocs(true, gate);
  } catch {
    return false;
  }
}

export async function houseStepNeedsGate(opts: {
  companyId: string;
  houseId: string;
  stepKey: string;
}): Promise<boolean> {
  if (!houseStepNeedsUnitDocs(opts.stepKey)) return false;
  try {
    const gate = await loadUnitDocGate({ companyId: opts.companyId, projectHouseId: opts.houseId, stepKey: opts.stepKey });
    return completionBlockedByUnitDocs(true, gate);
  } catch {
    return false;
  }
}
