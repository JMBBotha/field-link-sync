import type { SectionKey } from "@/components/notifications/notificationSections";

/**
 * Bell filters and action buttons (design 12, 16 Dec 2026), on top of PR #302's grouped bell.
 * Labels never include a client name; buttons open the same page tapping the alert already opens.
 */
export type BellFilter = "all" | "action" | "money";

const ACTION_TYPES = /accepted|request_|reassign|blocked|approval|overdue|new_lead|lead_assigned|unassigned/;
const MONEY_TYPES = /payment|deposit|invoice|paid|eft|refund/;

export function isNeedsAction(type: string, section: SectionKey): boolean {
  return section === "walda" || section === "leads" || ACTION_TYPES.test(String(type || "").toLowerCase());
}
export function isMoney(type: string, section: SectionKey): boolean {
  return section === "invoices" || MONEY_TYPES.test(String(type || "").toLowerCase());
}

export function applyBellFilter<T extends { type: string }>(list: T[], f: BellFilter, sectionOf: (n: T) => SectionKey): T[] {
  if (f === "all") return list;
  return list.filter((n) => (f === "action" ? isNeedsAction(n.type, sectionOf(n)) : isMoney(n.type, sectionOf(n))));
}

export function bellActionLabel(type: string, section: SectionKey): string | null {
  const t = String(type || "").toLowerCase();
  if (t.includes("accepted")) return "Book job";
  if (section === "walda") return "Review";
  if (section === "leads") return "Open lead";
  if (section === "invoices") return "Open invoice";
  if (section === "quotes") return "Open quote";
  if (section === "jobs") return "Open job";
  return null;
}
