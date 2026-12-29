import { useQuery } from "@tanstack/react-query";
import { VanStockDesk } from "@/components/stock/VanStockDesk";
import { sb } from "@/components/supplierDocs/api";
import { useSearchParams } from "react-router-dom";

/** Office and admin: van levels, warehouse, top-up. Massair CT seed lives in the migration. */
export default function AdminVanStockPage() {
  const [params] = useSearchParams();
  const start = params.get("tab") === "topup" ? "topup" : params.get("tab") === "warehouse" ? "warehouse" : "vans";
  const { data: companyId } = useQuery({
    queryKey: ["my-company-id"],
    queryFn: async () => (await sb.rpc("caller_company_id")).data as string | null,
  });
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4" data-testid="van-stock-page">
      <VanStockDesk companyId={companyId} startTab={start} />
    </div>
  );
}
