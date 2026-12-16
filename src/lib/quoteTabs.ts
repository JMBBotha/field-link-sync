import { isExpired } from "@/lib/quotePipeline";

/**
 * Quotes list status tabs and the "Next step" column (design 04, 16 Dec 2026). Pure, browser-side, on rows the list already loads.
 * Expired = status "expired", or sent/viewed past valid_until (the pipeline's own rule). Lost = declined, rejected or lost.
 */
export type QuoteTab = "all" | "draft" | "sent" | "viewed" | "accepted" | "expired" | "lost";
export const QUOTE_TABS: { key: QuoteTab; label: string }[] = [
  { key: "all", label: "All" }, { key: "draft", label: "Draft" }, { key: "sent", label: "Sent" }, { key: "viewed", label: "Viewed" },
  { key: "accepted", label: "Accepted" }, { key: "expired", label: "Expired" }, { key: "lost", label: "Lost" },
];

export interface QuoteTabDoc {
  status: string | null;
  raw?: { valid_until?: string | null; sent_at?: string | null; viewed_at?: string | null; accepted_at?: string | null; declined_at?: string | null; updated_at?: string | null; created_at?: string | null; sales_engineer_id?: string | null; created_by?: string | null } | null;
}

const LOST = new Set(["declined", "rejected", "lost"]);

export function quoteTabOf(d: QuoteTabDoc, now = new Date()): Exclude<QuoteTab, "all"> | null {
  const s = String(d.status || "draft").toLowerCase();
  if (s === "expired") return "expired";
  if (LOST.has(s)) return "lost";
  if (s === "accepted") return "accepted";
  if (s === "sent" || s === "viewed") {
    if (isExpired({ valid_until: d.raw?.valid_until ?? null } as never, now)) return "expired";
    return s;
  }
  if (s === "draft") return "draft";
  return null;
}

export function countQuoteTabs(docs: QuoteTabDoc[], now = new Date()): Record<QuoteTab, number> {
  const c: Record<QuoteTab, number> = { all: docs.length, draft: 0, sent: 0, viewed: 0, accepted: 0, expired: 0, lost: 0 };
  for (const d of docs) { const t = quoteTabOf(d, now); if (t) c[t] += 1; }
  return c;
}

export function filterQuoteTab<T extends QuoteTabDoc>(docs: T[], tab: QuoteTab, now = new Date()): T[] {
  return tab === "all" ? docs : docs.filter((d) => quoteTabOf(d, now) === tab);
}

export function isMyQuote(d: QuoteTabDoc, userId: string | null | undefined): boolean {
  if (!userId) return false;
  return d.raw?.sales_engineer_id === userId || (!d.raw?.sales_engineer_id && d.raw?.created_by === userId);
}

const DAY = 86_400_000;
const jhbDay = (iso: string) => new Date(iso).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short" }).replace(/,/g, "");
const daysSince = (iso: string | null | undefined, now: Date) => (iso ? Math.floor((now.getTime() - new Date(iso).getTime()) / DAY) : 0);

/** Plain next step for a quote row, with a short "when" line. Follow-up after 3 days, the same nudge the pipeline uses. */
export function quoteNextStep(d: QuoteTabDoc, now = new Date()): { text: string; sub: string | null; overdue: boolean } {
  const tab = quoteTabOf(d, now);
  const r = d.raw || {};
  const sentSub = r.sent_at ? `Sent ${jhbDay(r.sent_at)}` : null;
  switch (tab) {
    case "draft": return { text: "Finish and send", sub: r.created_at ? `Started ${jhbDay(r.created_at)}` : null, overdue: false };
    case "sent": {
      const n = daysSince(r.sent_at, now);
      if (n >= 3) return { text: `Follow up, ${n} days waiting`, sub: sentSub, overdue: true };
      const due = r.sent_at ? new Date(new Date(r.sent_at).getTime() + 3 * DAY) : null;
      return { text: due ? `Follow up ${jhbDay(due.toISOString())}` : "Follow up", sub: sentSub, overdue: false };
    }
    case "viewed": {
      const n = daysSince(r.viewed_at || r.sent_at, now);
      return n >= 3 ? { text: `Follow up, ${n} days waiting`, sub: sentSub, overdue: true } : { text: "Follow up today", sub: sentSub, overdue: false };
    }
    case "accepted": return { text: "Book the job", sub: r.accepted_at ? `Accepted ${jhbDay(r.accepted_at)}` : null, overdue: false };
    case "expired": return { text: "Ask if still interested", sub: sentSub, overdue: false };
    case "lost": return { text: "No action", sub: r.declined_at ? `Declined ${jhbDay(r.declined_at)}` : null, overdue: false };
    default: return { text: "Open the quote", sub: null, overdue: false };
  }
}
