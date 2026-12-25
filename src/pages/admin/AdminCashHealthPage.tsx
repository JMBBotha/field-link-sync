import { Navigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCashflowAccess } from "@/hooks/useCashflow";
import { useCashHealth, useCashHealthEnabled } from "@/hooks/useCashHealth";
import CashHealthView, { type CashTab } from "@/components/cashhealth/CashHealthView";

/** Cash-flow health (phase 1). Owner/management only (_cf_ok, same as /admin/cashflow) and hidden until cf_settings.enabled is switched on. Stock stays on this page. */
export default function AdminCashHealthPage() {
  const { toast } = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get("tab") as CashTab) || "overview";
  const stockTab = tab === "stock";
  const access = useCashflowAccess();
  const flag = useCashHealthEnabled();
  const allowed = access.allowed === true;
  const canLoad = allowed && (flag.enabled || stockTab);
  const q = useCashHealth(access.companyId, canLoad);

  if (access.loading || flag.loading) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (access.error || flag.error || access.missingCompany) {
    return (
      <div className="space-y-3 p-6 text-sm">
        <p className="text-muted-foreground">Couldn't check whether you can open {stockTab ? "Stock" : "cash-flow health"}.</p>
        <Button type="button" variant="outline" onClick={() => { access.refetch(); flag.refetch(); }}>Try again</Button>
      </div>
    );
  }
  if (access.allowed === false) {
    return <div className="p-6 text-sm text-muted-foreground">Only owners and admins can see {stockTab ? "stock" : "cash-flow health"}.</div>;
  }
  if (!allowed) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (!flag.enabled && !stockTab) return <Navigate to="/admin/cashflow" replace />;
  if (q.isError) return <div className="p-6 text-sm text-red-600">Cash-flow health couldn't load: {(q.error as Error)?.message}</div>;
  if (!q.data) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  return <CashHealthView tab={tab} onTab={(t) => setSp(t === "overview" ? {} : { tab: t }, { replace: true })} data={q.data} actions={q.actions} notify={(msg, error) => toast({ title: msg, variant: error ? "destructive" : undefined })} />;
}
