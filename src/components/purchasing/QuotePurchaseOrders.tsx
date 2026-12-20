import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { QuotePoStrip } from "@/components/purchasing/PurchaseOrdersView";
import { createDraftPosForQuote, loadPurchaseOrders } from "@/lib/purchaseOrdersLoad";

/** Accepted work: the quote's purchase order(s) (Johan 14 Dec 07:47).
 *  Only office roles can read POs (RLS po_office_ok); for anyone else the query errors or is empty and nothing shows. */
export default function QuotePurchaseOrders({ quoteId, accepted, className }: { quoteId: string; accepted: boolean; className?: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const company = useQuery({
    queryKey: ["caller-company-id"],
    queryFn: async () => ((await (supabase as unknown as { rpc: (fn: string) => Promise<{ data: unknown }> }).rpc("caller_company_id")).data as string | null) ?? null,
  });
  const companyId = company.data || null;
  const office = useQuery({
    queryKey: ["po-office-ok", companyId],
    enabled: !!companyId,
    queryFn: async () => !!(await (supabase as unknown as { rpc: (fn: string, args: unknown) => Promise<{ data: unknown }> }).rpc("po_office_ok", { _company: companyId })).data,
  });
  const pos = useQuery({
    queryKey: ["quote-pos", quoteId],
    enabled: !!companyId && !!quoteId && office.data === true,
    queryFn: () => loadPurchaseOrders(companyId as string, { quoteId }),
  });
  if (!companyId || office.data !== true || pos.isLoading || pos.error) return null;
  const rows = pos.data || [];
  if (!rows.length && !accepted) return null;
  const create = async () => {
    setCreating(true);
    try {
      const out = await createDraftPosForQuote(quoteId);
      const made = out.created || [];
      toast({ title: made.length ? "Draft " + made.map((p) => p.po_number).join(", ") + " made" : "No catalogue units or materials on this quote to order" });
      await qc.invalidateQueries({ queryKey: ["quote-pos", quoteId] });
      qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    } catch (e: unknown) {
      toast({ title: "Could not make the purchase order", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setCreating(false);
    }
  };
  return <div className={className}><QuotePoStrip rows={rows} accepted={accepted} onCreate={create} creating={creating} /></div>;
}
