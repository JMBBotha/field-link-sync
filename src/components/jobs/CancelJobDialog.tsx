import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { CANCEL_JOB_REASONS, JOB_LIST_QUERY_KEYS, cancelJob, type CancelJobReasonId } from "@/lib/cancelJob";

type PaidInfo = { blocked: boolean; invoiceNumber: string | null };

/** Paid / part-paid invoice, or a recorded payment on the job's invoice: cancelling is blocked (server checks again). */
export async function jobPaidInvoice(jobId: string): Promise<PaidInfo> {
  const { data: job } = await (supabase.from("jobs") as any).select("invoice_id").eq("id", jobId).maybeSingle();
  const invId = job?.invoice_id;
  if (!invId) return { blocked: false, invoiceNumber: null };
  const [{ data: inv }, { data: pays }] = await Promise.all([
    (supabase.from("invoices") as any).select("status, invoice_number").eq("id", invId).maybeSingle(),
    (supabase.from("payments") as any).select("id, status").eq("invoice_id", invId),
  ]);
  const st = String(inv?.status || "").toLowerCase();
  const hasPayment = ((pays || []) as any[]).some((p) => !["failed", "cancelled", "canceled"].includes(String(p.status || "paid").toLowerCase()));
  return { blocked: st === "paid" || st === "partially_paid" || hasPayment, invoiceNumber: inv?.invoice_number ?? null };
}

/** Simple reason picker + Confirm. Nothing is deleted: the job moves to the Cancelled filter and can be reopened. */
export default function CancelJobDialog({ jobId, jobTitle, open, onOpenChange, onDone }: {
  jobId: string | null;
  jobTitle?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [reason, setReason] = useState<CancelJobReasonId | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const paid = useQuery({
    queryKey: ["job-cancel-paid", jobId],
    enabled: open && !!jobId,
    queryFn: () => jobPaidInvoice(jobId!),
  });
  const blocked = paid.data?.blocked === true;
  const needNote = reason === "other";
  const canConfirm = !!reason && (!needNote || note.trim().length >= 2) && !blocked && !busy;

  const reset = () => { setReason(""); setNote(""); };
  const confirm = async () => {
    if (!jobId || !reason) return;
    setBusy(true);
    try {
      await cancelJob(jobId, reason, note.trim());
      toast({ title: "Job cancelled", description: "Find it under Cancelled on the Jobs page. You can reopen it there." });
      JOB_LIST_QUERY_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      reset();
      onOpenChange(false);
      onDone?.();
    } catch (e: any) {
      toast({ title: "Couldn't cancel the job", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-w-md" data-testid="cancel-job-dialog">
        <DialogHeader>
          <DialogTitle>Cancel job</DialogTitle>
          <DialogDescription>
            {jobTitle ? <span className="block font-medium text-foreground">{jobTitle}</span> : null}
            The job moves to Cancelled. Nothing is deleted, and you can reopen it later.
          </DialogDescription>
        </DialogHeader>
        {blocked ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-300" data-testid="cancel-job-blocked">
            This job has a paid invoice{paid.data?.invoiceNumber ? ` (${paid.data.invoiceNumber})` : ""}, so it can't be cancelled.
          </p>
        ) : (
          <div className="space-y-2" data-testid="cancel-job-reasons">
            <p className="text-sm font-medium">Why is this job being cancelled?</p>
            {CANCEL_JOB_REASONS.map((r) => (
              <label key={r.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm">
                <input type="radio" name="cancel-job-reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
                {r.label}
              </label>
            ))}
            <Textarea value={note} maxLength={300} rows={2} placeholder={needNote ? "Type the reason" : "Note (optional)"} aria-label="Cancel reason note" onChange={(e) => setNote(e.target.value)} data-testid="cancel-job-note" />
          </div>
        )}
        <DialogFooter>
          <button type="button" className="fl-btn-secondary px-4" onClick={() => onOpenChange(false)} disabled={busy}>Back</button>
          {!blocked && (
            <button type="button" className="fl-btn-primary px-4" data-testid="cancel-job-confirm" disabled={busy} onClick={() => {
              if (!reason) {
                toast({ title: "Choose a cancellation reason first", variant: "destructive" });
                return;
              }
              if (needNote && note.trim().length < 2) {
                toast({ title: "Add a short reason note", variant: "destructive" });
                return;
              }
              void confirm();
            }}>
              {busy ? "Cancelling…" : "Cancel job"}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
