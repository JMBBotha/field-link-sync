/** Unit-document gate: a job or project-house unit step may be marked done only
 *  when a unit document is on file, or an audited exception is logged.
 *  Stock-supplied units satisfy the gate when they trace back to an intake document. */

export const UNIT_DOC_TYPES = ["delivery_note", "supplier_invoice", "warranty"] as const;
export type UnitDocType = (typeof UNIT_DOC_TYPES)[number];

export const EXCEPTION_REASONS = ["existing_stock", "client_supplied", "legacy_pre_field_lynk", "docs_to_follow"] as const;
export type ExceptionReason = (typeof EXCEPTION_REASONS)[number];

export const EXCEPTION_REASON_LABELS: Record<ExceptionReason, string> = {
  existing_stock: "Existing stock (already on the shelf)",
  client_supplied: "Client supplied the unit",
  legacy_pre_field_lynk: "Legacy job from before Field Lynk",
  docs_to_follow: "Documents to follow",
};

export const UNIT_STEP_KEYS = ["units", "commissioning"] as const;

export function isUnitDocType(t: string | null | undefined): boolean {
  return (UNIT_DOC_TYPES as readonly string[]).includes(String(t || ""));
}

export function isExceptionReason(r: string | null | undefined): r is ExceptionReason {
  return (EXCEPTION_REASONS as readonly string[]).includes(String(r || ""));
}

export function jobNeedsUnitDocs(job: { job_type?: string | null; quote_id?: string | null; project_house_id?: string | null } | null | undefined): boolean {
  if (!job) return false;
  const t = String(job.job_type || "").toLowerCase();
  if (["service", "service_call", "repair", "maintenance"].includes(t)) return false;
  if (t === "installation" || t === "install") return true;
  if (job.project_house_id) return true;
  if (job.quote_id) return true;
  return false;
}

export function houseStepNeedsUnitDocs(stepKey: string | null | undefined): boolean {
  return (UNIT_STEP_KEYS as readonly string[]).includes(String(stepKey || ""));
}

export type GateDoc = {
  id: string;
  company_id: string;
  doc_type: string;
};

export type GateLink = {
  document_id: string;
  company_id: string;
  job_id?: string | null;
  project_house_id?: string | null;
  quote_id?: string | null;
  status?: string | null;
};

export type GateLine = {
  document_id: string;
  company_id: string;
  job_id?: string | null;
};

export type GateIntake = {
  id?: string;
  company_id: string;
  supplier_document_id?: string | null;
  job_id?: string | null;
  project_house_id?: string | null;
};

export type GateMovement = {
  company_id: string;
  job_id?: string | null;
  supplier_document_id?: string | null;
  intake_id?: string | null;
  unit_id?: string | null;
};

export type GateUnit = {
  id?: string;
  company_id: string;
  received_job_id?: string | null;
  project_house_id?: string | null;
  supplier_document_id?: string | null;
  intake_id?: string | null;
};

export type GateException = {
  company_id: string;
  job_id?: string | null;
  quote_id?: string | null;
  project_house_id?: string | null;
  step_key?: string | null;
  reason: string;
  resolved_at?: string | null;
};

export type UnitDocEvidence = {
  companyId: string;
  jobId?: string | null;
  quoteId?: string | null;
  projectHouseId?: string | null;
  stepKey?: string | null;
  documents: GateDoc[];
  links?: GateLink[];
  lines?: GateLine[];
  intakes?: GateIntake[];
  movements?: GateMovement[];
  units?: GateUnit[];
  exceptions?: GateException[];
};

export type UnitDocGateResult = {
  satisfied: boolean;
  via: "document" | "stock" | "exception" | null;
  documentIds: string[];
  openDocsToFollow: boolean;
  exceptionReason: ExceptionReason | null;
};

const sameCo = (row: { company_id: string }, companyId: string) => row.company_id === companyId;

function docById(docs: GateDoc[], id: string | null | undefined, companyId: string): GateDoc | undefined {
  if (!id) return undefined;
  return docs.find((d) => d.id === id && sameCo(d, companyId) && isUnitDocType(d.doc_type));
}

function intakeDocId(intakes: GateIntake[], intakeId: string | null | undefined, companyId: string): string | null {
  if (!intakeId) return null;
  const row = intakes.find((i) => i.id === intakeId && sameCo(i, companyId));
  return row?.supplier_document_id || null;
}

/** True when evidence for this company shows a unit document, a stock-traced intake doc, or a logged exception. */
export function evaluateUnitDocGate(ev: UnitDocEvidence): UnitDocGateResult {
  const co = ev.companyId;
  const docs = (ev.documents || []).filter((d) => sameCo(d, co));
  const found = new Set<string>();

  for (const link of ev.links || []) {
    if (!sameCo(link, co)) continue;
    if (link.status && link.status !== "confirmed") continue;
    const hitsJob = !!ev.jobId && link.job_id === ev.jobId;
    const hitsHouse = !!ev.projectHouseId && link.project_house_id === ev.projectHouseId;
    const hitsQuote = !!ev.quoteId && link.quote_id === ev.quoteId;
    if (!hitsJob && !hitsHouse && !hitsQuote) continue;
    const doc = docById(docs, link.document_id, co);
    if (doc) found.add(doc.id);
  }

  for (const line of ev.lines || []) {
    if (!sameCo(line, co) || !ev.jobId || line.job_id !== ev.jobId) continue;
    const doc = docById(docs, line.document_id, co);
    if (doc) found.add(doc.id);
  }

  for (const intake of ev.intakes || []) {
    if (!sameCo(intake, co)) continue;
    const hitsJob = !!ev.jobId && intake.job_id === ev.jobId;
    const hitsHouse = !!ev.projectHouseId && intake.project_house_id === ev.projectHouseId;
    if (!hitsJob && !hitsHouse) continue;
    const doc = docById(docs, intake.supplier_document_id, co);
    if (doc) found.add(doc.id);
  }

  let viaStock = false;
  for (const mv of ev.movements || []) {
    if (!sameCo(mv, co) || !ev.jobId || mv.job_id !== ev.jobId) continue;
    const direct = docById(docs, mv.supplier_document_id, co);
    if (direct) { found.add(direct.id); viaStock = true; continue; }
    const fromIntake = docById(docs, intakeDocId(ev.intakes || [], mv.intake_id, co), co);
    if (fromIntake) { found.add(fromIntake.id); viaStock = true; }
  }

  for (const unit of ev.units || []) {
    if (!sameCo(unit, co)) continue;
    const hitsJob = !!ev.jobId && unit.received_job_id === ev.jobId;
    const hitsHouse = !!ev.projectHouseId && unit.project_house_id === ev.projectHouseId;
    if (!hitsJob && !hitsHouse) continue;
    const direct = docById(docs, unit.supplier_document_id, co);
    if (direct) { found.add(direct.id); viaStock = true; continue; }
    const fromIntake = docById(docs, intakeDocId(ev.intakes || [], unit.intake_id, co), co);
    if (fromIntake) { found.add(fromIntake.id); viaStock = true; }
  }

  if (found.size > 0) {
    return {
      satisfied: true,
      via: viaStock && found.size > 0 ? "stock" : "document",
      documentIds: [...found],
      openDocsToFollow: false,
      exceptionReason: null,
    };
  }

  const exceptions = (ev.exceptions || []).filter((x) => {
    if (!sameCo(x, co) || x.resolved_at) return false;
    if (ev.jobId && x.job_id === ev.jobId) return true;
    if (ev.projectHouseId && x.project_house_id === ev.projectHouseId) {
      if (!ev.stepKey || !x.step_key || x.step_key === ev.stepKey) return true;
    }
    if (ev.quoteId && x.quote_id === ev.quoteId && !x.job_id) return true;
    return false;
  });

  const blocking = exceptions.find((x) => x.reason !== "docs_to_follow" && isExceptionReason(x.reason));
  if (blocking && isExceptionReason(blocking.reason)) {
    return { satisfied: true, via: "exception", documentIds: [], openDocsToFollow: false, exceptionReason: blocking.reason };
  }
  const follow = exceptions.find((x) => x.reason === "docs_to_follow");
  if (follow) {
    return { satisfied: true, via: "exception", documentIds: [], openDocsToFollow: true, exceptionReason: "docs_to_follow" };
  }

  return { satisfied: false, via: null, documentIds: [], openDocsToFollow: false, exceptionReason: null };
}

/** Plain completion is blocked when the gate is required and nothing is on file. */
export function completionBlockedByUnitDocs(needsDocs: boolean, gate: UnitDocGateResult): boolean {
  return needsDocs && !gate.satisfied;
}

export function gateBlockMessage(): string {
  return "Unit documents must be on file, or an audited exception logged, before this step can be marked done.";
}
