import type { Deal } from "@/lib/quotePipeline";
import type { V8Col } from "@/lib/v8Flow";

/**
 * Look-only helpers for the pipeline restyle (design 05, 16 Dec 2026). Stages, columns and moves are unchanged.
 * Orange stays for money: only the Invoiced bar (money owed) uses it.
 */
export const STAGE_BAR: Record<V8Col, string> = {
  lead: "#94A3B8",
  quote: "#3D9BEB",
  accepted: "#1E6FBF",
  booked: "#0EA5E9",
  invoiced: "#C2410C",
  paid: "#16A34A",
  lost: "#94A3B8",
};

export type DealNote = { text: string; overdue: boolean };
const FOLLOW_UP_DAYS = 3;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** One short follow-up line per card, from the deal's existing days and flags. */
export function dealNote(d: Pick<Deal, "stage" | "days" | "flags">, col: V8Col): DealNote | null {
  if (d.flags.includes("expired")) return { text: "Expired, ask if still interested", overdue: true };
  if (col === "quote") {
    if (d.flags.includes("stale")) return { text: `Overdue: follow up, ${plural(d.days, "day")} waiting`, overdue: true };
    if (d.flags.includes("no_view")) return { text: `Not opened yet, ${plural(d.days, "day")}`, overdue: true };
    if (d.days >= FOLLOW_UP_DAYS) return { text: "Follow up today", overdue: false };
    const left = FOLLOW_UP_DAYS - d.days;
    return { text: left === 1 ? "Follow up tomorrow" : `Follow up in ${left} days`, overdue: false };
  }
  if (col === "accepted") return d.days > 2 ? { text: `Accepted ${plural(d.days, "day")} ago, not booked`, overdue: true } : { text: "Book the job", overdue: false };
  if (col === "invoiced") return d.days > 7 ? { text: `Overdue: unpaid ${plural(d.days, "day")}`, overdue: true } : { text: `Waiting for payment, ${plural(d.days, "day")}`, overdue: false };
  return null;
}

export function colSummary(list: { value: number }[]): { count: number; total: number } {
  return { count: list.length, total: list.reduce((s, d) => s + (Number.isFinite(d.value) ? d.value : 0), 0) };
}
