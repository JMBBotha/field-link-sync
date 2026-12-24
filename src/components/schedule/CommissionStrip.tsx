import { useNavigate } from "react-router-dom";
import { randOrZero, type CommissionRollup } from "@/lib/repCommission";

export default function CommissionStrip({
  title,
  rollup,
  compact,
}: {
  title: string;
  rollup: CommissionRollup;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  if (compact) {
    return (
      <button
        type="button"
        data-testid="commission-bar"
        onClick={() => navigate("/admin/commissions")}
        className="mt-2.5 flex h-11 w-full items-center gap-2 rounded-[14px] border border-white/15 bg-white/10 px-2 text-left"
      >
        <span className="text-xs font-semibold text-white/80 truncate">{title}</span>
        <span className="h-4 w-px bg-white/20" />
        <span className="flex flex-col leading-tight">
          <span className="text-[9.5px] font-semibold text-white/55" title="Payable (Fully Paid)">Payable</span>
          <b className="text-[12.5px] text-[#7FE0B4]">{randOrZero(rollup.payable)}</b>
        </span>
        <span className="flex flex-col leading-tight">
          <span className="text-[9.5px] font-semibold text-white/55">Pending (Unpaid)</span>
          <b className="text-[12.5px] text-[#F5C400]">{randOrZero(rollup.pending)}</b>
        </span>
        <span className="ml-auto text-white/70">›</span>
      </button>
    );
  }
  return (
    <div data-testid="commission-strip" className="frs-card mx-0 mt-3 flex min-h-[58px] flex-wrap items-center gap-3 px-3 py-2">
      <div className="pr-3">
        <b className="block text-sm font-extrabold">{title}</b>
      </div>
      <div className="flex items-center gap-2 border-l border-[#E3E9EE] px-4 dark:border-[#1F3550]">
        <span className="h-2.5 w-2.5 rounded-full bg-[#22A06B]" />
        <div>
          <span className="block text-[11.5px] font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Payable (Fully Paid)</span>
          <b className="text-[17px] font-extrabold">{randOrZero(rollup.payable)}</b>
        </div>
      </div>
      <div className="flex items-center gap-2 border-l border-[#E3E9EE] px-4 dark:border-[#1F3550]">
        <span className="h-2.5 w-2.5 rounded-full bg-[#F5C400]" />
        <div>
          <span className="block text-[11.5px] font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Pending (Quoted / Unpaid)</span>
          <b className="text-[17px] font-extrabold">{randOrZero(rollup.pending)}</b>
        </div>
      </div>
      <div className="flex items-center gap-2 border-l border-[#E3E9EE] px-4 dark:border-[#1F3550]">
        <span className="h-2.5 w-2.5 rounded-full bg-[#3D9BEB]" />
        <div>
          <span className="block text-[11.5px] font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Accepted Quotes</span>
          <b className="text-[17px] font-extrabold">{rollup.accepted} <small className="text-[12.5px] font-bold text-[#6B7886]">/ {rollup.quoted}</small></b>
        </div>
      </div>
      <button
        type="button"
        data-testid="commission-full-breakdown"
        onClick={() => navigate("/admin/commissions")}
        className="ml-auto inline-flex h-[38px] items-center rounded-full border border-[#BFE3F6] bg-[#E8F5FC] px-4 text-[13px] font-bold text-[#11658F] dark:border-[#1F3550] dark:bg-[#122238] dark:text-[#7FCBF0]"
      >
        Full Breakdown →
      </button>
    </div>
  );
}
