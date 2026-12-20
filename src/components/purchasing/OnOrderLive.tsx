import { useQuery } from "@tanstack/react-query";
import { OnOrderCard } from "@/components/purchasing/PurchaseOrdersView";
import { loadPurchaseOrders } from "@/lib/purchaseOrdersLoad";

/** Cash-flow health: "Owed to suppliers · on order" from the purchase orders. Hidden when there are none. */
export default function OnOrderLive({ companyId }: { companyId: string | null | undefined }) {
  const pos = useQuery({
    queryKey: ["purchase-orders", companyId],
    enabled: !!companyId,
    queryFn: () => loadPurchaseOrders(companyId as string),
  });
  if (!pos.data || pos.data.length === 0) return null;
  return <OnOrderCard rows={pos.data} href="/admin/purchase-orders" />;
}
