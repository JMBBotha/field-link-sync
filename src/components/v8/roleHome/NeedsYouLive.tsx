import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/components/ui/sonner";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useInvoiceDue } from "@/hooks/useInvoiceDue";
import { feedback } from "@/lib/feedback";
import { PaymentReminderDialog } from "@/components/invoicing/PaymentReminderDialog";
import { deriveNeedsYou, type NeedsYouAction, type NeedsYouItem, type RequestSource, type RevisionSource } from "@/lib/needsYou";
import { NeedsYouQueue } from "./NeedsYouQueue";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

const fmtRev = (n: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(n || 0);

/** Loads the three existing sources and wires each card to the same action the app already uses. */
export function NeedsYouLive() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { companyId } = useUserCompanyId();
  const due = useInvoiceDue();
  const [reminder, setReminder] = useState<{ invoiceId?: string; followupId?: string } | null>(null);

  const owner = useQuery({
    queryKey: ["is-my-company-owner"],
    queryFn: async () => (await db.rpc("is_my_company_owner")).data === true,
  });

  const revisions = useQuery({
    queryKey: ["quote-client-revisions-pending", "needs-you", companyId],
    enabled: !!companyId,
    refetchInterval: 60_000,
    queryFn: async (): Promise<RevisionSource[]> => {
      const { data, error } = await db.from("quote_client_revisions")
        .select("id, quote_id, total, original_total, created_at, contact_name")
        .eq("status", "pending").order("created_at", { ascending: true }).limit(50);
      if (error) throw error;
      const rows = (data || []) as RevisionSource[];
      const ids = [...new Set(rows.map((r) => r.quote_id))];
      if (ids.length) {
        const { data: qs } = await db.from("quotes").select("id, quote_number, customer_name").in("id", ids);
        const m = new Map(((qs || []) as any[]).map((q) => [q.id, q]));
        rows.forEach((r) => { const q = m.get(r.quote_id); if (q) { r.quote_number = q.quote_number; r.customer_name = q.customer_name; } });
      }
      return rows;
    },
  });

  const requests = useQuery({
    queryKey: ["invoice-requests", "needs-you"],
    refetchInterval: 60_000,
    queryFn: async (): Promise<RequestSource[]> => {
      const { data, error } = await db.from("invoice_requests")
        .select("id, job_id, customer_name, technician_id, as_quoted, extra_items, extra_hours, finished_at, created_at")
        .eq("status", "pending").order("created_at", { ascending: true }).limit(50);
      if (error) throw error;
      const rows = (data || []) as (RequestSource & { technician_id?: string | null })[];
      const techIds = [...new Set(rows.map((r) => r.technician_id).filter(Boolean))] as string[];
      if (techIds.length) {
        const { data: ps } = await db.from("profiles").select("id, full_name").in("id", techIds);
        const names = new Map(((ps || []) as any[]).map((p) => [p.id, String(p.full_name || "").trim()]));
        rows.forEach((r) => { r.technician_name = r.technician_id ? names.get(r.technician_id) || null : null; });
      }
      return rows;
    },
  });

  const items = deriveNeedsYou({
    revisions: revisions.data,
    requests: requests.data,
    due: due.canSee ? due.rows : [],
    isOwner: owner.data === true,
  });

  const refresh = () => {
    ["quote-client-revisions-pending", "invoice-requests", "invoice-due", "payment-followups", "quotes", "ready-to-invoice", "yard-books"]
      .forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };

  const onAction = async (item: NeedsYouItem, action: NeedsYouAction): Promise<boolean> => {
    let ok = false;
    switch (action.key) {
      case "approve_revision":
      case "reject_revision": {
        // Same confirm and RPC as ClientRevisionActions on the Quotes list.
        const approve = action.key === "approve_revision";
        const total = item.ref.revisionTotal || 0;
        if (!window.confirm(approve ? `Approve the client's revised quote (${fmtRev(total)})? It becomes the live quote.` : "Reject the client's changes? The original quote stays live.")) return false;
        const { error } = await db.rpc("decide_client_revision", { p_revision_id: item.ref.revisionId, p_approve: approve });
        if (error) { toast.error("Could not save", { description: error.message }); return false; }
        toast.success(approve ? "Client changes approved" : "Client changes rejected");
        ok = true;
        break;
      }
      case "approve_request": {
        // Same RPC as the Invoice requests card: makes/reuses the DRAFT balance invoice, nothing is sent.
        const { data: invId, error } = await db.rpc("approve_invoice_request", { p_id: item.ref.requestId });
        if (error) { toast.error("Could not approve", { description: error.message }); return false; }
        toast.success("Signed off – draft invoice ready", {
          description: "Check it and send it when you're happy.",
          action: invId ? { label: "Open draft", onClick: () => navigate(`/admin/invoices/${invId}`) } : undefined,
        });
        ok = true;
        break;
      }
      case "approve_followup":
      case "decline_followup": {
        // Same RPC as Payment follow-ups / the due chip review. Approving sends nothing.
        const approve = action.key === "approve_followup";
        const { data, error } = await db.rpc("pf_decide", { p_id: item.ref.followupId, p_approve: approve, p_message: null });
        if (error) { toast.error(error.message); return false; }
        if (data !== (approve ? "approved" : "declined")) { toast.error(String(data || "This reminder could not be saved.")); return false; }
        toast.success(approve ? "Approved. Use Send reminder to send it once." : "Declined. Nothing will be sent.");
        ok = approve ? false : true; // approved reminders stay listed as "ready to send"
        break;
      }
      case "send_followup":
        // Opens the existing branded preview; its Send keeps the existing "sends once" confirm.
        setReminder({ followupId: item.ref.followupId || undefined });
        return false;
      case "send_reminder":
        setReminder({ invoiceId: item.ref.invoiceId });
        return false;
      default:
        return false;
    }
    if (ok || action.key === "approve_followup") {
      feedback("success");
      refresh();
    }
    return ok;
  };

  return (
    <>
      <NeedsYouQueue
        items={items}
        loading={revisions.isLoading || requests.isLoading || due.loading}
        onAction={onAction}
        onOpen={(href) => navigate(href)}
      />
      {reminder && (
        <PaymentReminderDialog
          followupId={reminder.followupId ?? null}
          invoiceId={reminder.invoiceId ?? null}
          open
          onOpenChange={(o) => { if (!o) setReminder(null); }}
          onSent={() => { setReminder(null); refresh(); }}
        />
      )}
    </>
  );
}

export default NeedsYouLive;
