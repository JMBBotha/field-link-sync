import { cn } from "@/lib/utils";

/** Small progress ring with the percentage in the middle. Orange when the job is late. */
export function ProgressRing({ percent, late = false, size = 56, className }: { percent: number; late?: boolean; size?: number; className?: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center", className)} style={{ width: size, height: size }} role="img" aria-label={`${p}% done`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-sky-100 dark:text-white/10" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)}
          stroke={late ? "#C2410C" : "#29A9E1"} />
      </svg>
      <span className="absolute text-caption font-semibold tabular-nums text-slate-800 dark:text-slate-100">{p}%</span>
    </span>
  );
}
