import { useEffect, useState } from "react";
import { CheckCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/components/ui/sonner";
import { useRole } from "@/hooks/useRole";
import { cn } from "@/lib/utils";

/** Mark as sent (without emailing), Johan 2026-10-13 13:45. Shared by quotes and invoices in every company.
 *  Permission, status change, audit log and the owner notification all happen server-side in mark_document_sent. */
// p111 (Johan t2038u): labels only. Picking one never emails, downloads or WhatsApps anything.
export const SENT_CHANNELS = [
  { k: "email", label: "Email" },
  { k: "pdf_downloaded", label: "PDF downloaded" },
  { k: "whatsapp", label: "WhatsApp" },
  { k: "in_person", label: "In person" },
  { k: "other", label: "Other" },
] as const;
const LEGACY: Record<string, string> = { handed_over: "Handed over" };
export const channelLabel = (c?: string | null) => SENT_CHANNELS.find((x) => x.k === c)?.label ?? (c && LEGACY[c]) ?? "Other";

export function SentManuallyBadge({ doc, className }: { doc: { sent_method?: string | null; sent_channel?: string | null; status?: string | null }; className?: string }) {
  if (doc?.sent_method !== "manual") return null;
  return (
    <span data-testid="sent-manually-badge" title="Marked as sent without emailing"
      className={cn("inline-flex items-center gap-1 rounded-full border border-[#29A9E1]/40 bg-[#29A9E1]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#0b5e8a] dark:text-[#7cc8f0] whitespace-nowrap", className)}>
      <CheckCheck className="h-3 w-3" />Sent manually · {channelLabel(doc.sent_channel)}
    </span>
  );
}

export function MarkSentManuallyButton({ kind, id, status, onDone, size = "sm", className, anyRole, forceOpen, hideTrigger, onForceClose }: {
  kind: "quote" | "invoice"; id: string; status?: string | null; onDone?: () => void; size?: "sm" | "default"; className?: string;
  /** Show for sales reps too (the server still limits reps to their own documents). */ anyRole?: boolean;
  /** Open the same dialog from a row menu. The menu owns the trigger. */
  forceOpen?: boolean; hideTrigger?: boolean; onForceClose?: () => void;
}) {
  const { isAdmin, isDispatcher } = useRole();
  const [open, setOpen] = useState(false);
  const [ch, setCh] = useState<string>("email");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const close = () => { setOpen(false); onForceClose?.(); };
  // Techs/viewers never see it; reps are limited to their own docs by the server.
  if (status !== "draft" || !(anyRole || isAdmin || isDispatcher)) return null;
  const save = async () => {
    setBusy(true);
    const { error } = await (supabase.rpc as any)("mark_document_sent", { p_kind: kind, p_id: id, p_channel: ch, p_note: note || null });
    setBusy(false);
    if (error) { toast.error(error.message || "Could not mark as sent"); return; }
    toast.success(`${kind === "quote" ? "Quote" : "Invoice"} marked as sent · ${channelLabel(ch)}`);
    setNote(""); close(); onDone?.();
  };
  return (
    <>
      {!hideTrigger && (
        <Button variant="outline" size={size} className={className} onClick={() => setOpen(true)} data-testid="mark-sent-manual">
          <CheckCheck className="mr-2 h-4 w-4" />Mark as sent
        </Button>
      )}
      <Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); else close(); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Mark as sent (no email)</DialogTitle>
            <DialogDescription>Use this when the client already has the {kind} another way. Nothing is emailed.{kind === "quote" ? " The client link can then be accepted." : " It then counts as outstanding."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="text-sm font-medium">How was it sent?</div>
            <div className="grid grid-cols-3 gap-2">
              {SENT_CHANNELS.map((c) => (
                <Button key={c.k} type="button" variant={ch === c.k ? "default" : "outline"} size="sm" onClick={() => setCh(c.k)}>{c.label}</Button>
              ))}
            </div>
            <Textarea placeholder="Note (optional), e.g. sent from my own email" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Mark as sent</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
