import { useNavigate } from "react-router-dom";
import { CheckCircle2, Clock, FileCheck2 } from "lucide-react";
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
        className="mt-2.5 flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-[14px] border border-white/15 bg-white/10 px-2 text-left transition-colors hover:bg-white/15 active:scale-[0.99]"
      >
        <span className="text-xs font-semibold text-white/80 truncate">{title}</span>
        <span className="h-4 w-px bg-white/20" />
        <span className="flex flex-col leading-tight">
          <span className="inline-flex items-center gap-1 text-caption font-semibold text-white/55" title="Payable (Fully Paid)">
            <CheckCircle2 className="h-3 w-3 text-[#7FE0B4]" aria-hidden="true" />
            Payable
          </span>
          <b className="text-caption text-[#7FE0B4] tabular-nums">{randOrZero(rollup.payable)}</b>
        </span>
        <span className="flex flex-col leading-tight">
          <span className="inline-flex items-center gap-1 text-caption font-semibold text-white/55">
            <Clock className="h-3 w-3 text-[#F5C400]" aria-hidden="true" />
            Pending (Unpaid)
          </span>
          <b className="text-caption text-[#F5C400] tabular-nums">{randOrZero(rollup.pending)}</b>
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
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22A06B]" aria-hidden="true" />
        <div>
          <span className="block text-caption font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Payable (Fully Paid)</span>
          <b className="text-headline font-extrabold tabular-nums">{randOrZero(rollup.payable)}</b>
        </div>
      </div>
      <div className="flex items-center gap-2 border-l border-[#E3E9EE] px-4 dark:border-[#1F3550]">
        <Clock className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
        <div>
          <span className="block text-caption font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Pending (Quoted / Unpaid)</span>
          <b className="text-headline font-extrabold tabular-nums">{randOrZero(rollup.pending)}</b>
        </div>
      </div>
      <div className="flex items-center gap-2 border-l border-[#E3E9EE] px-4 dark:border-[#1F3550]">
        <FileCheck2 className="h-4 w-4 shrink-0 text-[#1D74C6]" aria-hidden="true" />
        <div>
          <span className="block text-caption font-semibold text-[#5A6877] dark:text-[#8CA2BA]">Accepted Quotes</span>
          <b className="text-headline font-extrabold tabular-nums">{rollup.accepted} <small className="text-caption font-bold text-[#6B7886] tabular-nums">/ {rollup.quoted}</small></b>
        </div>
      </div>
      <button
        type="button"
        data-testid="commission-full-breakdown"
        onClick={() => navigate("/admin/commissions")}
        className="ml-auto inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[#BFE3F6] bg-[#E8F5FC] px-4 text-caption font-bold text-[#11658F] transition-colors hover:bg-[#d8eefb] active:scale-[0.98] dark:border-[#1F3550] dark:bg-[#122238] dark:text-[#7FCBF0]"
      >
        Full Breakdown →
      </button>
    </div>
  );
}
