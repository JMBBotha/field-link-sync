import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { EXCEPTION_REASON_LABELS, EXCEPTION_REASONS, type ExceptionReason } from "@/lib/unitDocGate";
import { logStepDocException } from "@/lib/unitDocGateLoad";
import { attachDocFile, sb } from "@/components/supplierDocs/api";
import { useToast } from "@/hooks/use-toast";

export default function UnitDocGateDialog({
  open, onOpenChange, companyId, jobId, quoteId, houseId, stepKey, onCleared,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  companyId: string;
  jobId?: string | null;
  quoteId?: string | null;
  houseId?: string | null;
  stepKey?: string | null;
  onCleared: () => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState<ExceptionReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const attach = async (file: File) => {
    setBusy(true);
    try {
      const { data: doc, error } = await sb.from("supplier_job_documents").insert({
        company_id: companyId, doc_type: "delivery_note", doc_number: file.name, source: "manual",
      }).select("id, company_id").single();
      if (error) throw error;
      await attachDocFile(doc, file);
      if (houseId) {
        const linked = await sb.rpc("sjd_link_house", { p_document_id: doc.id, p_house_id: houseId, p_note: "Linked from unit-document gate" });
        if (linked.error) throw linked.error;
      } else if (jobId) {
        const linked = await sb.rpc("sjd_link", { p_document_id: doc.id, p_job_id: jobId, p_customer_id: null, p_note: "Linked from unit-document gate" });
        if (linked.error) throw linked.error;
      }
      toast({ title: "Unit document linked" });
      onCleared();
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: "Could not attach document", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const saveException = async () => {
    if (!reason) { toast({ title: "Pick a reason", variant: "destructive" }); return; }
    setBusy(true);
    try {
      await logStepDocException({ reason, jobId, quoteId, houseId, stepKey, note });
      toast({
        title: reason === "docs_to_follow" ? "Logged: documents to follow" : "Exception logged",
        description: reason === "docs_to_follow" ? "The step can be marked done. Housekeeping stays open until a document is linked." : undefined,
      });
      onCleared();
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: "Could not log exception", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="unit-doc-gate-dialog">
        <DialogHeader>
          <DialogTitle>Unit documents needed</DialogTitle>
          <DialogDescription>
            Marking this step done needs a delivery note, supplier invoice, or warranty on file. Attach or link a document, or log one of the audited reasons.
          </DialogDescription>
        </DialogHeader>
        <label className="inline-flex">
          <input type="file" accept="application/pdf,image/*" className="hidden" data-testid="unit-doc-attach" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void attach(f); }} />
          <span className="cursor-pointer text-sm border rounded-md px-3 py-2">Attach / link a unit document</span>
        </label>
        <div className="space-y-2">
          <Label>Or log a reason</Label>
          {EXCEPTION_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <input type="radio" name="unit-doc-reason" checked={reason === r} onChange={() => setReason(r)} data-testid={`unit-doc-reason-${r}`} />
              {EXCEPTION_REASON_LABELS[r]}
            </label>
          ))}
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" data-testid="unit-doc-note" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={() => void saveException()} disabled={busy || !reason} data-testid="unit-doc-exception-save">Log reason and continue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
