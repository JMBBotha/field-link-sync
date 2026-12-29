import { useNavigate } from "react-router-dom";
import { CheckCircle2, Clock } from "lucide-react";
import { useRepCommission } from "@/hooks/useRepCommission";
import { randOrZero, type CommissionRollup } from "@/lib/repCommission";
import { Skeleton } from "@/components/ui/skeleton";

export default function CommissionQuickView({
  collapsed,
  fixture,
}: {
  collapsed?: boolean;
  fixture?: CommissionRollup | null;
}) {
  const navigate = useNavigate();
  const live = useRepCommission(null);
  if (collapsed) return null;
  if (!fixture && live.hide) return null;
  const rollup = fixture ?? live.rollup;
  if (!fixture && live.loading) {
    return (
      <div data-testid="commission-quick-view" className="frs-cq w-[calc(100%-8px)] text-left space-y-1.5" aria-busy="true">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-white/55">Commission</div>
        <Skeleton className="h-4 w-full bg-white/15" />
        <Skeleton className="h-4 w-3/4 bg-white/15" />
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid="commission-quick-view"
      onClick={() => navigate("/admin/commissions")}
      className="frs-cq w-[calc(100%-8px)] cursor-pointer text-left transition-colors hover:bg-white/10 active:scale-[0.99]"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-white/55">Commission</span>
      </div>
      <div className="flex h-6 items-center gap-2">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#3DD68C]" aria-hidden="true" />
        <span className="text-[12.5px] text-white/80" title="Payable (Fully Paid)">Payable</span>
        <b className="ml-auto text-sm font-extrabold text-[#7FE0B4] tabular-nums">{randOrZero(rollup.payable)}</b>
      </div>
      <div className="flex h-6 items-center gap-2">
        <Clock className="h-3.5 w-3.5 shrink-0 text-[#F5C400]" aria-hidden="true" />
        <span className="text-[12.5px] text-white/80" title="Pending (Quoted / Unpaid)">Pending</span>
        <b className="ml-auto text-sm font-extrabold text-[#F5C400] tabular-nums">{randOrZero(rollup.pending)}</b>
      </div>
    </button>
  );
}
