/**
 * Invoice, quote and job search for Mandy. Matches number and client, and also
 * title, project, site, house, address, reference, notes and line items.
 * "house number 18" / "house 18" / "H18" / "unit 18" all mean House 18.
 * Misheard client names reuse rankSpokenNames: "Build" / "Bolt Construction"
 * still find Built Construction, and Wayne Moore-style near-misses stay in.
 */

import { rankSpokenNames } from "./mandyNameMatch.ts";

export const HOUSE_EMBED = "project_house:project_houses(id, house_no, notes, project_id, project:projects(name, code))";

const FILLER = new Set([
  "look", "for", "one", "that", "says", "say", "said", "the", "a", "an", "please",
  "find", "search", "show", "me", "invoice", "invoices", "quote", "quotes",
  "estimate", "estimates", "job", "jobs", "document", "documents", "of", "on",
  "in", "with", "and", "or", "to", "from", "any", "which", "what", "is", "there",
  "this", "those", "these", "my", "our", "we", "did", "do", "can", "you",
  "if", "have", "has", "had", "will", "would", "could", "should", "want",
  "need", "open", "still",
]);

const HOUSE_PHRASE = /\b(?:house|unit)\s*(?:number|no\.?|#)?\s*([0-9]{1,4}[a-z]?)\b|\bh\s*([0-9]{1,4}[a-z]?)\b/i;

export function safeSearch(query: string): string {
  return String(query || "").replace(/[%_\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function extractHouseNo(query: string): string | null {
  const m = HOUSE_PHRASE.exec(String(query || ""));
  const no = (m?.[1] || m?.[2] || "").trim();
  return no ? no.toUpperCase() : null;
}

export function contentTokens(query: string): string[] {
  const house = extractHouseNo(query);
  let rest = String(query || "").toLowerCase();
  if (house) rest = rest.replace(HOUSE_PHRASE, " ");
  return rest
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !FILLER.has(t) && t !== house?.toLowerCase());
}

export function flattenText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(flattenText).filter(Boolean).join(" ");
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).map(flattenText).filter(Boolean).join(" ");
  }
  return "";
}

function houseNeedles(no: string): string[] {
  const n = no.toLowerCase();
  return [`house_no:${n}`, `house ${n}`, `house number ${n}`, `house no ${n}`, `house no. ${n}`, `unit ${n}`, `h${n}`];
}

export function haystackHasHouse(haystack: string, houseNo: string): boolean {
  const hay = haystack.toLowerCase();
  const n = houseNo.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(?:^|\\s)house_no:${n}(?:\\s|$)`).test(hay)) return true;
  if (new RegExp(`\\b(?:house|unit)\\s*(?:number|no\\.?|#)?\\s*${n}\\b`, "i").test(hay)) return true;
  if (new RegExp(`\\bh\\s*${n}\\b`, "i").test(hay)) return true;
  return houseNeedles(houseNo).some((needle) => hay.includes(needle));
}

/** 0 = no match. Exact token hits score 1; closest spoken names stay at or above 0.55. */
export function documentMatchScore(haystack: string, query: string): number {
  const q = safeSearch(query);
  if (!q) return 0;
  const hay = haystack.toLowerCase();
  const house = extractHouseNo(q);
  if (house && !haystackHasHouse(hay, house)) return 0;
  const tokens = contentTokens(q);
  if (!tokens.length) return Boolean(house) || hay.includes(q.toLowerCase()) ? 1 : 0;
  if (tokens.every((token) => hay.includes(token))) return 1;
  const ranked = rankSpokenNames(tokens.join(" "), [{ hay: haystack }], (row) => row.hay, 1);
  return ranked[0]?.score ?? 0;
}

export function documentMatches(haystack: string, query: string): boolean {
  return documentMatchScore(haystack, query) >= 0.55;
}

type HouseEmbed = {
  house_no?: string | null;
  notes?: string | null;
  project?: { name?: string | null; code?: string | null } | null;
} | null;

function houseBits(house: HouseEmbed, extraNos: Array<string | null | undefined> = []): string {
  const nos = [house?.house_no, ...extraNos].map((n) => String(n || "").trim()).filter(Boolean);
  const labels = nos.flatMap((n) => [`house_no:${n}`, `House ${n}`, `H${n}`, `unit ${n}`]);
  return [labels.join(" "), house?.notes, house?.project?.name, house?.project?.code].filter(Boolean).join(" ");
}

export function invoiceHaystack(inv: Record<string, unknown>, extra: string[] = []): string {
  return flattenText([
    inv.invoice_number, inv.customer_name, inv.customer_address, inv.notes, inv.status,
    houseBits((inv.project_house as HouseEmbed) || null, extra),
    inv.line_items, inv.coverage_notes, extra,
  ]);
}

export function quoteHaystack(quote: Record<string, unknown>, extra: string[] = []): string {
  return flattenText([
    quote.quote_number, quote.customer_name, quote.notes, quote.reference_text, quote.client_summary,
    quote.option_label, quote.status, houseBits((quote.project_house as HouseEmbed) || null),
    extra,
  ]);
}

export function jobHaystack(job: Record<string, unknown>, extra: string[] = []): string {
  return flattenText([
    job.title, job.address, job.description, job.job_type, job.status, job.customer_name,
    houseBits((job.project_house as HouseEmbed) || null),
    extra,
  ]);
}

export function shortClientName(name: unknown): string {
  return String(name || "")
    .replace(/\s*\(pty\)\s*ltd\.?/ig, "")
    .replace(/\s+pty\.?\s*ltd\.?/ig, "")
    .replace(/\s+/g, " ")
    .trim();
}

function statusLabel(status: unknown): string {
  const s = String(status || "").trim();
  if (!s) return "";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function houseOrSiteLabel(row: { project_house?: HouseEmbed; notes?: unknown; line_items?: unknown; title?: unknown; address?: unknown }): string | null {
  const no = String(row.project_house?.house_no || "").trim();
  if (no) return `House ${no}`;
  const tagged = flattenText([row.notes, row.line_items, row.title, row.address]);
  const house = extractHouseNo(tagged);
  if (house) return `House ${house}`;
  const project = String(row.project_house?.project?.name || "").trim();
  if (project) return project;
  const address = String(row.address || "").trim();
  if (address) return address.split(",")[0]!.trim();
  return null;
}

export function invoicePickerLabel(inv: Record<string, unknown>): string {
  const parts = [
    String(inv.invoice_number || "Invoice"),
    shortClientName(inv.customer_name) || null,
    houseOrSiteLabel(inv as { project_house?: HouseEmbed; notes?: unknown; line_items?: unknown }),
  ].filter(Boolean);
  const status = statusLabel(inv.status);
  return status ? `${parts.join(" · ")} (${status})` : parts.join(" · ");
}

export function quotePickerLabel(quote: Record<string, unknown>): string {
  const parts = [
    String(quote.quote_number || "Quote"),
    shortClientName(quote.customer_name) || null,
    houseOrSiteLabel(quote as { project_house?: HouseEmbed; notes?: unknown }),
  ].filter(Boolean);
  const status = statusLabel(quote.status);
  return status ? `${parts.join(" · ")} (${status})` : parts.join(" · ");
}

export function jobPickerLabel(job: Record<string, unknown>): string {
  const site = houseOrSiteLabel(job as { project_house?: HouseEmbed; title?: unknown; address?: unknown });
  const title = String(job.title || "Job");
  const parts = [title, site && !title.toLowerCase().includes(site.toLowerCase()) ? site : null].filter(Boolean);
  const status = statusLabel(job.status);
  return status ? `${parts.join(" · ")} (${status})` : parts.join(" · ");
}

export function docNumberNeedle(query: string): string | null {
  const q = safeSearch(query);
  const tagged = q.match(/\b[A-Za-z]{0,3}-?\d[\d-]{3,}\b/);
  if (tagged) return tagged[0];
  const digits = q.match(/\b\d{4,}\b/);
  return digits ? digits[0] : null;
}

export function looksLikeDocNumber(query: string): boolean {
  return Boolean(docNumberNeedle(query));
}

/** Tight needles for indexed/ilike lookups. Never the whole spoken sentence. */
export function searchNeedles(query: string): string[] {
  const q = safeSearch(query);
  const house = extractHouseNo(q);
  const tokens = contentTokens(q);
  const needles = new Set<string>();
  if (house) {
    needles.add(`house ${house}`);
    needles.add(`house number ${house}`);
    needles.add(`unit ${house}`);
    needles.add(`h${house}`);
  }
  const number = docNumberNeedle(q);
  if (number) needles.add(number);
  if (tokens.length) needles.add(tokens.join(" "));
  if (!needles.size && q.length >= 2) needles.add(q);
  return [...needles].filter((p) => p.length >= 2).slice(0, 6);
}

/** Extra needles when the exact search missed: each word, a 3-letter prefix, sounds-like stems. */
export function fuzzySearchNeedles(query: string): string[] {
  const tokens = contentTokens(query);
  const needles = new Set<string>();
  for (const token of tokens) {
    if (token.length >= 3) needles.add(token);
    if (token.length >= 4) needles.add(token.slice(0, 3));
  }
  return [...needles].filter((p) => p.length >= 3).slice(0, 8);
}

export function orIlike(columns: string[], needles: string[]): string {
  return needles.flatMap((needle) => columns.map((col) => `${col}.ilike.%${needle}%`)).join(",");
}

export function lineItemSearchPatterns(query: string): string[] {
  return searchNeedles(query);
}
