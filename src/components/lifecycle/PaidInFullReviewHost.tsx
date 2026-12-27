import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useSalesRep } from "@/hooks/useSalesRep";
import { PAYMENT_CHANGED_EVENT } from "@/lib/paymentChanged";
import {
  PAID_IN_FULL_PROMPT, invoiceIsPaidInFull, paidInFullOpenSteps, shouldPromptPaidInFull,
  type OpenLifecycleStep, type PaidInFullContext,
} from "@/lib/paidInFullReview";
import { loadUnitDocGate } from "@/lib/unitDocGateLoad";
import { jobNeedsUnitDocs } from "@/lib/unitDocGate";
import { jobHref, quoteHref } from "@/lib/recordLinks";
import UnitDocGateDialog from "@/components/lifecycle/UnitDocGateDialog";
import { useToast } from "@/hooks/use-toast";

const sb = supabase as any;
const SNOOZE_KEY = (companyId: string, invoiceId: string) => `fl.pif.${companyId}.${invoiceId}`;

async function loadContext(companyId: string, invoiceId: string): Promise<PaidInFullContext | null> {
  const { data: inv } = await sb.from("invoices").select("id, company_id, status, grand_total, quote_id, customer_id, project_house_id, invoice_number").eq("id", invoiceId).eq("company_id", companyId).maybeSingle();
  if (!inv) return null;
  const [{ data: payments }, { data: quote }, { data: jobs }, { data: houseSteps }] = await Promise.all([
    sb.from("payments").select("amount, status, gateway").eq("invoice_id", invoiceId),
    inv.quote_id ? sb.from("quotes").select("id, company_id, status, customer_id, customer_name, quote_number, project_house_id").eq("id", inv.quote_id).eq("company_id", companyId).maybeSingle() : Promise.resolve({ data: null }),
    sb.from("jobs").select("id, company_id, status, title, customer_id, quote_id, invoice_id, scheduled_for, job_type").eq("company_id", companyId).or(
      [`invoice_id.eq.${invoiceId}`, inv.quote_id ? `quote_id.eq.${inv.quote_id}` : "", inv.customer_id ? `customer_id.eq.${inv.customer_id}` : ""].filter(Boolean).join(","),
    ),
    inv.project_house_id
      ? sb.from("project_house_steps").select("id, house_id, company_id, step_key, label, done, paid").eq("house_id", inv.project_house_id).eq("company_id", companyId)
      : Promise.resolve({ data: [] }),
  ]);
  const jobRows = jobs || [];
  const linked = jobRows.filter((j: any) => j.invoice_id === invoiceId || (inv.quote_id && j.quote_id === inv.quote_id));
  const needsDocs = linked.some((j: any) => jobNeedsUnitDocs(j)) || !!inv.project_house_id;
  let unitDocsSatisfied: boolean | undefined;
  if (needsDocs) {
    const gate = await loadUnitDocGate({ companyId, jobId: linked[0]?.id, quoteId: inv.quote_id, projectHouseId: inv.project_house_id });
    unitDocsSatisfied = gate.satisfied;
  }
  return {
    companyId,
    invoice: inv,
    payments: payments || [],
    quote: quote || null,
    jobs: linked,
    unlinkedJobs: jobRows.filter((j: any) => !j.quote_id && !j.invoice_id),
    houseSteps: houseSteps || [],
    unitDocsSatisfied,
  };
}

function readSnooze(companyId: string, invoiceId: string) {
  try { return JSON.parse(localStorage.getItem(SNOOZE_KEY(companyId, invoiceId)) || "null"); } catch { return null; }
}

/** After a payment, if the invoice is paid in full and steps are still open, ask. Never closes steps on its own. */
export default function PaidInFullReviewHost() {
  const { companyId } = useUserCompanyId();
  const { isSalesRep } = useSalesRep();
  const { toast } = useToast();
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [ctx, setCtx] = useState<PaidInFullContext | null>(null);
  const [review, setReview] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [pendingStep, setPendingStep] = useState<OpenLifecycleStep | null>(null);

  useEffect(() => {
    if (!companyId || isSalesRep) return;
    const onPay = (e: Event) => {
      const id = (e as CustomEvent).detail?.invoiceId;
      if (id) setInvoiceId(id);
    };
    window.addEventListener(PAYMENT_CHANGED_EVENT, onPay);
    return () => window.removeEventListener(PAYMENT_CHANGED_EVENT, onPay);
  }, [companyId, isSalesRep]);

  useEffect(() => {
    if (!companyId || !invoiceId) return;
    let cancelled = false;
    (async () => {
      const next = await loadContext(companyId, invoiceId);
      if (cancelled || !next) return;
      if (!invoiceIsPaidInFull(next.invoice, next.payments)) { setInvoiceId(null); return; }
      const { data: row } = await sb.from("paid_in_full_reviews").select("action, snoozed_until").eq("company_id", companyId).eq("invoice_id", invoiceId).maybeSingle();
      const local = readSnooze(companyId, invoiceId);
      const snooze = row
        ? { dismissed: row.action === "not_yet" || row.action === "reviewed", snoozedUntil: row.snoozed_until }
        : local;
      if (!shouldPromptPaidInFull(next, snooze)) { setInvoiceId(null); return; }
      setCtx(next);
      setReview(false);
    })();
    return () => { cancelled = true; };
  }, [companyId, invoiceId]);

  const close = () => { setCtx(null); setInvoiceId(null); setReview(false); };

  const record = async (action: "later" | "not_yet" | "reviewed") => {
    if (!companyId || !invoiceId) return;
    localStorage.setItem(SNOOZE_KEY(companyId, invoiceId), JSON.stringify({
      dismissed: action !== "later",
      snoozedUntil: action === "later" ? new Date(Date.now() + 24 * 3600_000).toISOString() : null,
    }));
    await sb.rpc("record_paid_in_full_review", { p_invoice: invoiceId, p_action: action, p_snooze_hours: 24 });
    close();
  };

  const confirmStep = async (step: OpenLifecycleStep) => {
    if (!ctx || !companyId) return;
    try {
      if (step.kind === "unit_docs" || (step.kind === "job_open" && ctx.unitDocsSatisfied === false) || (step.kind === "house_step" && ["units", "commissioning"].includes(step.stepKey || "") && ctx.unitDocsSatisfied === false)) {
        setPendingStep(step);
        setGateOpen(true);
        return;
      }
      if (step.kind === "no_job" && step.suggestedJobId && ctx.invoice.quote_id) {
        const { error } = await sb.from("jobs").update({ quote_id: ctx.invoice.quote_id, invoice_id: ctx.invoice.id }).eq("id", step.suggestedJobId).eq("company_id", companyId);
        if (error) throw error;
      } else if (step.kind === "no_job") {
        const { error } = await sb.from("jobs").insert({
          company_id: companyId,
          title: ctx.quote?.quote_number ? `Completed · ${ctx.quote.quote_number}` : `Completed · ${ctx.invoice.invoice_number || "paid quote"}`,
          status: "scheduled",
          customer_id: ctx.invoice.customer_id,
          quote_id: ctx.invoice.quote_id,
          invoice_id: ctx.invoice.id,
          job_type: "installation",
        });
        if (error) throw error;
        toast({ title: "Job record created", description: "Review it, then mark it completed when the unit documents are on file." });
      } else if (step.kind === "job_open" && step.jobId) {
        const { error } = await sb.from("jobs").update({ status: "completed" }).eq("id", step.jobId).eq("company_id", companyId);
        if (error) throw error;
      } else if (step.kind === "house_step" && step.houseId && step.stepKey) {
        const { error } = await sb.from("project_house_steps").update({ done: true, paid: true, done_at: new Date().toISOString() }).eq("house_id", step.houseId).eq("step_key", step.stepKey).eq("company_id", companyId);
        if (error) throw error;
      }
      const next = invoiceId ? await loadContext(companyId, invoiceId) : null;
      setCtx(next);
      if (next && paidInFullOpenSteps(next).length === 0) await record("reviewed");
    } catch (e: any) {
      toast({ title: "Could not confirm that step", description: e?.message, variant: "destructive" });
    }
  };

  if (!ctx) return null;
  const steps = paidInFullOpenSteps(ctx);

  return (
    <>
      <Dialog open={!review} onOpenChange={(o) => { if (!o) void record("later"); }}>
        <DialogContent data-testid="paid-in-full-prompt">
          <DialogHeader>
            <DialogTitle>{PAID_IN_FULL_PROMPT}</DialogTitle>
            <DialogDescription>
              {ctx.invoice.invoice_number || "This invoice"} is paid in full, and some steps are still open. Nothing is marked done until you review and confirm.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => void record("later")} data-testid="pif-later">Later</Button>
            <Button variant="outline" onClick={() => void record("not_yet")} data-testid="pif-not-yet">Not yet</Button>
            <Button onClick={() => setReview(true)} data-testid="pif-review">Yes, review steps</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={review} onOpenChange={(o) => { if (!o) setReview(false); }}>
        <DialogContent data-testid="paid-in-full-review" className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review open steps</DialogTitle>
            <DialogDescription>Each step shows the evidence found. Confirm one at a time. Payment never closes a step by itself.</DialogDescription>
          </DialogHeader>
          <ul className="space-y-3">
            {steps.map((s) => (
              <li key={s.key} className="rounded-xl border p-3 text-sm" data-testid={`pif-step-${s.kind}`}>
                <div className="font-medium">{s.label}</div>
                <div className="text-muted-foreground">{s.evidence}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {s.jobId && <Link to={jobHref(s.jobId)} className="text-[#157098] hover:underline">Open job</Link>}
                  {ctx.invoice.quote_id && <Link to={quoteHref(ctx.invoice.quote_id)} className="text-[#157098] hover:underline">Open quote</Link>}
                  <Button size="sm" onClick={() => void confirmStep(s)} data-testid={`pif-confirm-${s.kind}`}>Confirm this step</Button>
                </div>
              </li>
            ))}
            {!steps.length && <li className="text-sm text-muted-foreground">All steps look closed. You can dismiss this review.</li>}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => void record("reviewed")}>Done reviewing</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {companyId && (
        <UnitDocGateDialog
          open={gateOpen}
          onOpenChange={setGateOpen}
          companyId={companyId}
          jobId={pendingStep?.jobId}
          quoteId={ctx.invoice.quote_id}
          houseId={pendingStep?.houseId || ctx.invoice.project_house_id}
          stepKey={pendingStep?.stepKey}
          onCleared={() => { if (pendingStep) void confirmStep({ ...pendingStep, kind: pendingStep.kind === "unit_docs" ? "unit_docs" : pendingStep.kind }); setPendingStep(null); }}
        />
      )}
    </>
  );
}
