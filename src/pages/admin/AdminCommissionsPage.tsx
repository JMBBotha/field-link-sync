import { useV8Role } from "@/components/v8/V8Sidebar";
import SalesTracker from "@/components/sales/SalesTracker";
import CommissionStrip from "@/components/schedule/CommissionStrip";
import { useRepCommission } from "@/hooks/useRepCommission";
import { useAuth } from "@/contexts/AuthContext";
import "@/components/schedule/repSchedule.css";

/** /admin/commissions — full breakdown. Techs never land here. Figures come from get_sales_tracker + quote profit. */
export default function AdminCommissionsPage({ fixture }: { fixture?: { title: string; rollup: { payable: number; pending: number; accepted: number; quoted: number; acceptedLabel: string } } }) {
  const role = useV8Role();
  const { user } = useAuth();
  const live = useRepCommission(role === "sales" ? user?.id ?? null : null);
  if (role === "tech") return <p className="p-6 text-sm">Sales commissions are not shown on the technician view.</p>;
  const rollup = fixture?.rollup ?? live.rollup;
  const title = fixture?.title ?? (role === "sales" ? "My commission" : "Sales commission");
  return (
    <div className="frs v8-scope space-y-4 p-3 md:p-6" data-testid="commissions-page">
      <div>
        <h1 className="text-2xl font-extrabold">Commissions</h1>
        <p className="text-sm text-muted-foreground">Payable is fully paid earned commission, matching the live tracker. Pending is quoted work plus accepted quotes not yet fully paid. Amounts come from Field Lynk commission on items profit.</p>
      </div>
      <CommissionStrip title={title} rollup={rollup} />
      {!fixture && <SalesTracker />}
    </div>
  );
}
