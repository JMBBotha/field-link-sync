/**
 * Home Open leads grouped by client (Johan, 19 Dec 2026).
 * 24 leads stacked one under the other took two pages, and most were for one client.
 * Each client becomes one compact row, collapsed by default.
 */
import type { OpenLeadRow } from "@/lib/yardView";
import { formatRandWhole } from "@/lib/rand";

export type OpenLeadClientGroup = {
  key: string;
  customer: string;
  rows: OpenLeadRow[];
  count: number;
  /** Sum of the quote amounts in the group. Null when no row has an amount (e.g. new leads only). */
  total: number | null;
  totalLabel: string | null;
  /** Short status summary, e.g. "2 new · 4 draft · 6 sent". */
  summary: string;
  /** Draft quotes in the group that can be marked as sent. */
  drafts: OpenLeadRow[];
  stale: number;
};

/** "R76 427" / "R 76 427" / "R 1 234,50" -> number. Null when there is no amount. */
export function parseAmountLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const cleaned = label.replace(/[^\d,.-]/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
  if (!cleaned || !/\d/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function clientKey(customer: string | null | undefined): string {
  return (customer || "Client").trim().replace(/\s+/g, " ").toLowerCase() || "client";
}

const isDraft = (row: OpenLeadRow) => row.kind === "quote" && !!row.quoteId && String(row.docStatus || "").toLowerCase() === "draft";

function statusBucket(row: OpenLeadRow): "new" | "draft" | "sent" | "accepted" {
  if (row.kind === "lead" || row.stage === "New lead") return "new";
  if (row.stage === "Accepted") return "accepted";
  if (isDraft(row)) return "draft";
  return "sent";
}

export function groupOpenLeadsByClient(rows: OpenLeadRow[]): OpenLeadClientGroup[] {
  const map = new Map<string, OpenLeadRow[]>();
  for (const row of rows) {
    const key = clientKey(row.customer);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  const groups: OpenLeadClientGroup[] = [];
  for (const [key, list] of map) {
    let total: number | null = null;
    for (const row of list) {
      const n = parseAmountLabel(row.amountLabel);
      if (n != null) total = (total ?? 0) + n;
    }
    const counts = { new: 0, draft: 0, sent: 0, accepted: 0 };
    for (const row of list) counts[statusBucket(row)] += 1;
    const summary = ([
      ["new", counts.new],
      ["draft", counts.draft],
      ["sent", counts.sent],
      ["accepted", counts.accepted],
    ] as const).filter(([, n]) => n > 0).map(([label, n]) => `${n} ${label}`).join(" · ");
    groups.push({
      key,
      customer: list[0].customer || "Client",
      rows: list,
      count: list.length,
      total,
      totalLabel: total == null ? null : formatRandWhole(total),
      summary,
      drafts: list.filter(isDraft),
      stale: list.filter((row) => row.stale).length,
    });
  }
  // Biggest client first, then highest value, then name.
  return groups.sort((a, b) => b.count - a.count || (b.total ?? 0) - (a.total ?? 0) || a.customer.localeCompare(b.customer));
}
