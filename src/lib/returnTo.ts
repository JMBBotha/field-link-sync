/**
 * Back navigation to where a record was opened from (Johan 15 Dec 2026 11:17).
 * A client page opens quotes, invoices and jobs with ?returnTo=<client page + tab>.
 * Back / exit buttons use that when present, otherwise keep their old behaviour.
 */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value) return null;
  let v = value;
  try { v = decodeURIComponent(value); } catch { /* already decoded */ }
  // Only in-app paths; never protocol-relative or external URLs.
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return null;
  return v;
}

export function returnToFromSearch(search: string): string | null {
  return safeReturnTo(new URLSearchParams(search).get("returnTo"));
}

/** Add returnTo to a path, keeping any existing query. */
export function withReturnTo(path: string, returnTo: string | null | undefined): string {
  if (!returnTo) return path;
  const [base, hash = ""] = path.split("#");
  const sep = base.includes("?") ? "&" : "?";
  return base + sep + "returnTo=" + encodeURIComponent(returnTo) + (hash ? "#" + hash : "");
}

/** Client page URL with its active tab, e.g. /admin/customers/<id>?tab=quotes */
export function clientTabPath(customerId: string, tab: string): string {
  return "/admin/customers/" + customerId + (tab && tab !== "activity" ? "?tab=" + encodeURIComponent(tab) : "");
}

/** Tabs the client page understands (chips + More menu). */
export const CLIENT_TABS = new Set([
  "activity", "quotes", "invoices", "jobs", "sites", "projects", "supplierdocs",
  "details", "contacts", "contracts", "notes", "statement", "calls", "photos", "documents",
  "history", "credits", "oldsites", "relationship",
]);
