import { useNavigate } from "react-router-dom";
import { useRepCommission } from "@/hooks/useRepCommission";
import { randOrZero, type CommissionRollup } from "@/lib/repCommission";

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
      <div data-testid="commission-quick-view" className="frs-cq w-[calc(100%-8px)] text-left">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-white/55">Commission</div>
        <div className="mt-1 text-xs text-white/60">Loading…</div>
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid="commission-quick-view"
      onClick={() => navigate("/admin/commissions")}
      className="frs-cq w-[calc(100%-8px)] text-left"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-white/55">Commission</span>
      </div>
      <div className="flex h-6 items-center gap-2">
        <i className="h-2 w-2 shrink-0 rounded-full bg-[#3DD68C]" aria-hidden="true" />
        <span className="text-[12.5px] text-white/80" title="Payable (Fully Paid)">Payable</span>
        <b className="ml-auto text-sm font-extrabold text-[#7FE0B4]">{randOrZero(rollup.payable)}</b>
      </div>
      <div className="flex h-6 items-center gap-2">
        <i className="h-2 w-2 shrink-0 rounded-full bg-[#F5C400]" aria-hidden="true" />
        <span className="text-[12.5px] text-white/80" title="Pending (Quoted / Unpaid)">Pending</span>
        <b className="ml-auto text-sm font-extrabold text-[#F5C400]">{randOrZero(rollup.pending)}</b>
      </div>
    </button>
  );
}
