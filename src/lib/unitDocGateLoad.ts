/** Load unit-document evidence for one job or house, always filtered to company_id. */
import { supabase } from "@/integrations/supabase/client";
import { evaluateUnitDocGate, type UnitDocEvidence, type UnitDocGateResult } from "@/lib/unitDocGate";

const sb = supabase as any;

export async function loadUnitDocGate(opts: {
  companyId: string;
  jobId?: string | null;
  quoteId?: string | null;
  projectHouseId?: string | null;
  stepKey?: string | null;
}): Promise<UnitDocGateResult> {
  const { companyId } = opts;
  const empty: UnitDocEvidence = {
    companyId, jobId: opts.jobId, quoteId: opts.quoteId, projectHouseId: opts.projectHouseId, stepKey: opts.stepKey,
    documents: [], links: [], lines: [], intakes: [], movements: [], units: [], exceptions: [],
  };
  if (!companyId) return evaluateUnitDocGate(empty);

  const rpc = await sb.rpc("unit_docs_on_file", {
    p_company: companyId, p_job: opts.jobId ?? null, p_house: opts.projectHouseId ?? null, p_quote: opts.quoteId ?? null, p_step: opts.stepKey ?? null,
  });
  if (!rpc.error && typeof rpc.data === "boolean") {
    return { satisfied: rpc.data, via: rpc.data ? "document" : null, documentIds: [], openDocsToFollow: false, exceptionReason: null };
  }
  if (rpc.error && /unit_docs_on_file|schema cache|PGRST202|could not find/i.test(rpc.error.message || "")) {
    // Migration not applied yet: keep existing completion behaviour.
    return { satisfied: true, via: null, documentIds: [], openDocsToFollow: false, exceptionReason: null };
  }

  const [docs, links, lines, intakes, movements, units, exceptions] = await Promise.all([
    sb.from("supplier_job_documents").select("id, company_id, doc_type").eq("company_id", companyId),
    sb.from("supplier_job_document_links").select("document_id, company_id, job_id, project_house_id, quote_id, status").eq("company_id", companyId),
    sb.from("supplier_job_document_lines").select("document_id, company_id, job_id").eq("company_id", companyId),
    sb.from("stock_intakes").select("id, company_id, supplier_document_id, job_id, project_house_id").eq("company_id", companyId),
    sb.from("stock_movements").select("company_id, job_id, supplier_document_id, intake_id, unit_id").eq("company_id", companyId),
    sb.from("stock_units").select("id, company_id, received_job_id, project_house_id, supplier_document_id, intake_id").eq("company_id", companyId),
    sb.from("step_doc_exceptions").select("company_id, job_id, quote_id, project_house_id, step_key, reason, resolved_at").eq("company_id", companyId),
  ]);

  return evaluateUnitDocGate({
    ...empty,
    documents: docs.data || [],
    links: links.error ? [] : (links.data || []),
    lines: lines.data || [],
    intakes: intakes.error ? [] : (intakes.data || []),
    movements: movements.error ? [] : (movements.data || []),
    units: units.error ? [] : (units.data || []),
    exceptions: exceptions.error ? [] : (exceptions.data || []),
  });
}

export async function logStepDocException(opts: {
  reason: string;
  jobId?: string | null;
  quoteId?: string | null;
  houseId?: string | null;
  stepKey?: string | null;
  note?: string | null;
}): Promise<void> {
  const { error } = await sb.rpc("log_step_doc_exception", {
    p_reason: opts.reason,
    p_job: opts.jobId ?? null,
    p_quote: opts.quoteId ?? null,
    p_house: opts.houseId ?? null,
    p_step: opts.stepKey ?? null,
    p_note: opts.note ?? null,
  });
  if (error) {
    const ins = await sb.from("step_doc_exceptions").insert({
      reason: opts.reason,
      job_id: opts.jobId ?? null,
      quote_id: opts.quoteId ?? null,
      project_house_id: opts.houseId ?? null,
      step_key: opts.stepKey ?? null,
      note: opts.note ?? null,
    });
    if (ins.error) throw error;
  }
}
