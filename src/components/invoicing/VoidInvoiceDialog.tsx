import { useState } from "react";
import { Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { voidInvoiceBlockReason } from "@/lib/voidInvoice";

export default function VoidInvoiceDialog({
  invoice,
  amountPaid,
  paymentCount,
  onVoided,
}: {
  invoice: { id: string; invoice_number: string; status?: string | null };
  amountPaid: number;
  paymentCount: number;
  onVoided: () => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = voidInvoiceBlockReason({ status: invoice.status, amountPaid, paymentCount });

  const submit = async () => {
    const why = reason.trim();
    if (!why) {
      toast({ title: "Give a reason", description: "Say why this invoice is being voided.", variant: "destructive" });
      return;
    }
    setBusy(true);
    const { error } = await (supabase.rpc as any)("void_invoice", { p_invoice_id: invoice.id, p_reason: why });
    setBusy(false);
    if (error) {
      toast({ title: "Could not void", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Invoice voided", description: `${invoice.invoice_number} stays on file with the same number.` });
    setOpen(false);
    setReason("");
    onVoided();
  };

  if (blocked && blocked.includes("payments")) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="invoice-void-blocked">
        This invoice has payments. Use a credit note instead of voiding.
      </p>
    );
  }
  if (blocked) return null;

  return (
    <>
      <Button type="button" variant="outline" className="w-full h-11 rounded-lg" data-testid="invoice-void" onClick={() => setOpen(true)}>
        <Ban className="mr-2 h-4 w-4" /> Void invoice
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="invoice-void-dialog">
          <DialogHeader>
            <DialogTitle>Void invoice {invoice.invoice_number}?</DialogTitle>
            <DialogDescription>
              The invoice number stays. It drops out of receivables, reminders and dashboards. This cannot take a payment — use a credit note if money was received.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-reason">Reason</Label>
            <Textarea id="void-reason" data-testid="invoice-void-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this invoice is void" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" data-testid="invoice-void-confirm" disabled={busy} onClick={() => void submit()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Void invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
