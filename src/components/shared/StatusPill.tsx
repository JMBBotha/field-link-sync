import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  CircleDashed,
  Clock,
  Eye,
  FileText,
  PauseCircle,
  Send,
  Wrench,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type StatusTone = "green" | "red" | "gray" | "blue" | "amber";

const TONES: Record<StatusTone, string> = {
  green: "bg-brand-green/12 text-brand-green ring-brand-green/25",
  red: "bg-destructive/12 text-destructive ring-destructive/25",
  gray: "bg-muted text-muted-foreground ring-border",
  blue: "bg-link/12 text-link ring-link/25",
  amber: "bg-warning/15 text-warning ring-warning/30",
};

/** Maps common document/job statuses to a colored pill tone. */
export const toneForStatus = (status?: string | null): StatusTone => {
  const s = (status || "").toLowerCase().replace(/[_-]/g, " ").trim();
  if (["paid", "accepted", "approved", "completed", "done", "active", "won", "payable"].includes(s))
    return "green";
  if (["overdue", "declined", "rejected", "cancelled", "canceled", "failed", "lost", "void", "resolved before visit"].includes(s))
    return "red";
  if (["sent", "viewed", "pending", "in progress", "scheduled", "booked", "claimed", "coming up", "dispatched"].includes(s))
    return "blue";
  if (["partial", "due soon", "on hold", "awaiting", "needs attention"].includes(s)) return "amber";
  return "gray";
};

/** Maps a status string (with tone fallback) to a consistent lucide icon so status never relies on colour alone. */
export const iconForStatus = (status?: string | null, tone?: StatusTone): LucideIcon => {
  const s = (status || "").toLowerCase().replace(/[_-]/g, " ").trim();
  if (["paid", "accepted", "approved", "completed", "done", "active", "won", "payable"].includes(s))
    return CheckCircle2;
  if (["sent", "emailed"].includes(s)) return Send;
  if (["viewed", "opened"].includes(s)) return Eye;
  if (["scheduled", "booked", "coming up"].includes(s)) return Calendar;
  if (["in progress", "dispatched", "on site", "working"].includes(s)) return Wrench;
  if (["draft", "unsent"].includes(s)) return FileText;
  if (["on hold", "paused"].includes(s)) return PauseCircle;
  if (["void"].includes(s)) return Ban;
  if (["declined", "rejected", "cancelled", "canceled", "failed", "lost"].includes(s))
    return XCircle;
  if (["overdue", "urgent", "needs attention"].includes(s)) return AlertCircle;
  if (["pending", "partial", "due soon", "awaiting", "claimed"].includes(s)) return Clock;

  const resolvedTone = tone ?? toneForStatus(status);
  if (resolvedTone === "green") return CheckCircle2;
  if (resolvedTone === "red") return AlertCircle;
  if (resolvedTone === "amber") return Clock;
  if (resolvedTone === "blue") return Clock;
  return CircleDashed;
};

export const StatusIcon = ({
  status,
  tone,
  className,
}: {
  status?: string | null;
  tone?: StatusTone;
  className?: string;
}) => {
  const Icon = iconForStatus(status, tone);
  return <Icon className={cn("h-3.5 w-3.5 shrink-0", className)} aria-hidden="true" />;
};

interface StatusPillProps {
  status: string;
  tone?: StatusTone;
  className?: string;
}

const StatusPill = ({ status, tone, className }: StatusPillProps) => {
  const resolvedTone = tone ?? toneForStatus(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset",
        TONES[resolvedTone],
        className
      )}
    >
      <StatusIcon status={status} tone={resolvedTone} className="h-3 w-3" />
      <span>{status.replace(/[_-]/g, " ")}</span>
    </span>
  );
};

export default StatusPill;
