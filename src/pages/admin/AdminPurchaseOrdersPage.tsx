import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { OnOrderCard, PurchaseOrderDetail, PurchaseOrderList } from "@/components/purchasing/PurchaseOrdersView";
import { emailPurchaseOrder, loadPurchaseOrders, setPurchaseOrderStatus } from "@/lib/purchaseOrdersLoad";
import type { PoAction, PoRow } from "@/lib/purchaseOrders";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

const DONE: Record<PoAction, string> = {
  send: "emailed to the supplier",
  mark_ordered: "marked ordered",
  mark_received: "received: in stock, draft supplier bill added",
  cancel: "cancelled",
};

/** Purchase orders: Draft -> Ordered -> Received. Office roles (RLS po_office_ok). */
export default function AdminPurchaseOrdersPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { data: companyId } = useQuery({ queryKey: ["caller-company-id"], queryFn: async () => ((await db.rpc("caller_company_id")).data as string | null) ?? null });
  const list = useQuery({
    queryKey: ["purchase-orders", companyId],
    enabled: !!companyId,
    queryFn: () => loadPurchaseOrders(companyId as string),
  });
  const rows = useMemo(() => list.data || [], [list.data]);
  const open = id ? rows.find((row) => row.id === id) : undefined;

  const act = async (po: PoRow, action: PoAction) => {
    if (action === "cancel" && !window.confirm("Cancel " + po.po_number + "?")) return;
    if (action === "mark_received" && !window.confirm("Mark " + po.po_number + " received? The units count as in stock and a draft supplier bill is added.")) return;
    setBusy(true);
    try {
      if (action === "send") await emailPurchaseOrder(po.id);
      else await setPurchaseOrderStatus(po.id, action === "mark_ordered" ? "ordered" : action === "mark_received" ? "received" : "cancelled");
      toast({ title: po.po_number + " " + DONE[action] });
      await qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      qc.invalidateQueries({ queryKey: ["quote-pos"] });
      qc.invalidateQueries({ queryKey: ["supplier-bills"] });
    } catch (e: any) {
      toast({ title: "Could not update " + po.po_number, description: e?.message || String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (list.isLoading || !companyId) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (list.error) return <div className="p-6 text-sm text-red-600">Could not load purchase orders.</div>;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6" data-testid="purchase-orders-page">
      {open ? (
        <PurchaseOrderDetail po={open} onBack={() => navigate("/admin/purchase-orders")} onAction={act} busy={busy} />
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-bold">Purchase orders</h1>
            <p className="text-sm text-muted-foreground">A draft is made when a quote is accepted. Draft › Ordered › Received.</p>
          </div>
          <OnOrderCard rows={rows} />
          <PurchaseOrderList rows={rows} onOpen={(po) => navigate("/admin/purchase-orders/" + po.id)} />
        </>
      )}
    </div>
  );
}
