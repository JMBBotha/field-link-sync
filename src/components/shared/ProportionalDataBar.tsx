import { cn } from "@/lib/utils";
import type { CardAccent } from "@/lib/proportionalData";
import { isTargetHit } from "@/lib/motionFlip";
import "@/styles/dataBars.css";

export type ProportionalDataBarProps = {
  percent: number;
  label: string;
  ariaLabel: string;
  accent?: CardAccent;
  ticks?: boolean;
  className?: string;
};

/** Recessed hairline bar filled strictly from a caller-supplied real-data percent. */
export default function ProportionalDataBar({
  percent,
  label,
  ariaLabel,
  accent = null,
  ticks = true,
  className,
}: ProportionalDataBarProps) {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const targetHit = isTargetHit(percent) && accent !== "urgent";
  return (
    <div
      className={cn("fl-bar", className)}
      data-accent={accent || undefined}
      data-target-hit={targetHit ? "true" : undefined}
      data-testid="proportional-data-bar"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p)}
      aria-label={ariaLabel}
    >
      <div className="fl-bar-track" aria-hidden="true">
        {ticks && <span className="fl-bar-ticks" />}
        <span className="fl-bar-fill" style={{ width: `${p}%` }} />
      </div>
      <span className="fl-bar-readout tabular-nums">{label}</span>
    </div>
  );
}
