import type { LucideIcon, LucideProps } from "lucide-react";
import { Wrench, Snowflake } from "lucide-react";
import { cn } from "@/lib/utils";
import type { JobKind } from "@/lib/jobTypeChoice";

export const ICON_STROKE_WIDTH = 1.5;

export interface UiIconProps extends Omit<LucideProps, "ref"> {
  icon: LucideIcon;
  size?: number;
}

/**
 * Standard Field Lynk outline icon (24px Lucide grid, 1.5px stroke, rounded caps,
 * baseline-aligned to adjacent text, inheriting currentColor).
 */
export function UiIcon({ icon: Icon, size = 16, className, strokeWidth = ICON_STROKE_WIDTH, ...props }: UiIconProps) {
  return (
    <Icon
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden="true"
      className={cn("inline-block shrink-0 align-[-0.125em] text-current", className)}
      {...props}
    />
  );
}

export function JobKindIcon({ kind, className, size = 16 }: { kind?: JobKind | string | null; className?: string; size?: number }) {
  const Icon = kind === "installation" ? Snowflake : Wrench;
  return <UiIcon icon={Icon} size={size} className={className} />;
}
