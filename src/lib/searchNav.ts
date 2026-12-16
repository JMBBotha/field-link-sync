/**
 * Header search (design 11, 16 Dec 2026): keyboard movement and the "Go to" shortcuts.
 * The search itself (sources, fuzzy matching) is unchanged.
 */
export function moveIndex(i: number, delta: number, n: number): number {
  if (n <= 0) return -1;
  if (i < 0) return delta > 0 ? 0 : n - 1;
  return (i + delta + n) % n;
}

export type GoTo = { id: string; title: string; subtitle: string; path: string; words: string };
export const GO_TO: GoTo[] = [
  { id: "jobs-today", title: "Jobs today", subtitle: "Cards for today's jobs", path: "/admin/jobs", words: "jobs today schedule diary" },
  { id: "jobs-pipeline", title: "Pipeline", subtitle: "Leads to paid, by stage", path: "/admin/jobs?tab=pipeline", words: "pipeline deals stages sales" },
  { id: "quotes", title: "Quotes", subtitle: "Draft, sent, viewed, accepted", path: "/admin/quotes", words: "quotes estimates proposals" },
  { id: "invoices", title: "Invoices", subtitle: "Sent and owing", path: "/admin/invoices", words: "invoices money owing payments" },
  { id: "clients", title: "Clients", subtitle: "All clients", path: "/admin/customers", words: "clients customers" },
];

/** Go-to shortcuts that match the query (all of them when the box is empty). */
export function goToMatches(query: string): GoTo[] {
  const q = query.trim().toLowerCase();
  if (!q) return GO_TO;
  return GO_TO.filter((g) => g.words.split(" ").some((w) => w.startsWith(q)) || g.title.toLowerCase().includes(q));
}
