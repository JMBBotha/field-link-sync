/**
 * Shared list search (Johan 15 Dec 2026 11:10-11:11):
 *  - matches every field given (client name, company, reference, phone, email, site address);
 *  - forgives typos and partial words ("biult" / "wane" still find Built / Wayne);
 *  - ranks exact and prefix matches first, then closest similar names;
 *  - ignores case, punctuation and "(Pty) Ltd".
 * Plain TypeScript, no network. Used by the Quotes, Invoices, Clients, Suppliers, Jobs and global search lists.
 * Sounds-like words (Bolt ~ Built) use the same phonetic key as Mandy's name matcher.
 */

import { phoneticKey } from "@/lib/mandy/nameMatch";

const LEGAL_SUFFIX = /(?:\b|(?<=\s)|^)(\(\s*pty\s*\)\s*ltd|pty\s*ltd|\(\s*pty\s*\)|proprietary\s+limited|\(\s*edms\s*\)\s*bpk)\b\.?/gi;

/** Lower-case, drop "(Pty) Ltd", turn punctuation into spaces, collapse spaces. */
export function normalizeSearchText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(LEGAL_SUFFIX, " ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9@]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Damerau-Levenshtein distance (counts a swap of two letters as one typo). Stops early past max. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Allowed typos for a query word: none under 4 letters, 1 for 4-6, 2 from 7. */
function typoBudget(len: number): number {
  if (len < 4) return 0;
  if (len <= 6) return 1;
  return 2;
}

/**
 * Score one query word against one field. 0 = no match. Higher = closer.
 * 100 exact word, 90 word starts with it, 75 inside a word, then typo matches lower.
 */
function wordScore(q: string, words: string[], field: string): number {
  if (!q) return 0;
  let best = 0;
  if (words.includes(q)) return 100;
  for (const w of words) {
    if (w.startsWith(q)) best = Math.max(best, 90);
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 75);
  }
  if (best) return best;
  // Whole field with spaces removed (e.g. "builtconstruction" or a phone typed with spaces).
  if (q.length >= 3 && field.replace(/ /g, "").includes(q)) return 70;
  const budget = typoBudget(q.length);
  if (q.length >= 4) {
    const spoken = phoneticKey(q);
    if (spoken.length >= 3) {
      for (const w of words) {
        if (w.length >= 4 && phoneticKey(w) === spoken) best = Math.max(best, 58);
      }
    }
  }
  if (best) return best;
  if (!budget) return 0;
  for (const w of words) {
    const full = editDistance(q, w, budget);
    if (full <= budget) best = Math.max(best, 60 - full * 10);
    // Typo in the start of a longer word ("biult" vs "builtconstruction"? no) — compare against the same-length prefix.
    if (w.length > q.length) {
      for (const n of [q.length, q.length + 1, q.length - 1]) {
        if (n < 3 || n > w.length) continue;
        const pre = editDistance(q, w.slice(0, n), budget);
        if (pre <= budget) best = Math.max(best, 55 - pre * 10);
      }
    }
  }
  return best;
}

export interface SearchDoc { fields: (string | null | undefined)[]; /** phone digits etc. */ extra?: (string | null | undefined)[] }

/** Score a query against a row's fields. 0 = no match. */
export function scoreSearch(query: string, fields: (string | null | undefined | unknown)[]): number {
  const q = normalizeSearchText(query);
  if (!q) return 1;
  const norm = fields.map((f) => normalizeSearchText(f)).filter(Boolean);
  if (!norm.length) return 0;
  const digitsQ = String(query ?? "").replace(/\D/g, "");
  if (digitsQ.length >= 3 && digitsQ.length >= String(query ?? "").replace(/[\s+()-]/g, "").length) {
    // Phone-like query: compare digits only.
    const local = digitsQ.startsWith("27") ? "0" + digitsQ.slice(2) : digitsQ;
    const forms = (v: string) => {
      const out = new Set<string>();
      if (!v) return out;
      out.add(v);
      if (v.startsWith("27") && v.length > 9) out.add("0" + v.slice(2));
      if (!v.startsWith("0") && v.length === 9) out.add("0" + v);
      return out;
    };
    const needles = [...forms(digitsQ)];
    for (const f of fields) {
      const stored = [...forms(String(f ?? "").replace(/\D/g, ""))];
      if (stored.some((d) => needles.some((n) => d.includes(n)))) return 85;
    }
    void local;
  }
  // Whole-query exact / prefix on any field ranks top.
  let phrase = 0;
  for (const f of norm) {
    if (f === q) phrase = Math.max(phrase, 120);
    else if (f.startsWith(q)) phrase = Math.max(phrase, 110);
    else if (f.includes(q)) phrase = Math.max(phrase, 95);
  }
  const tokens = q.split(" ").filter(Boolean);
  let total = 0;
  for (const t of tokens) {
    let best = 0;
    for (const f of norm) {
      best = Math.max(best, wordScore(t, f.split(" "), f));
      if (best === 100) break;
    }
    if (!best) {
      // Email domains: "builtconstruction" typed as one word.
      if (t.length >= 3 && norm.some((f) => f.replace(/[@ ]/g, "").includes(t))) best = 70;
    }
    if (!best) return 0; // every word typed must match something
    total += best;
  }
  const avg = total / tokens.length;
  return Math.max(phrase, avg);
}

export function searchMatches(query: string, fields: (string | null | undefined | unknown)[]): boolean {
  return scoreSearch(query, fields) > 0;
}

/**
 * Filter and rank rows. Empty query returns rows unchanged.
 * Ties keep the original order (usually newest first).
 */
export function fuzzyFilter<T>(rows: T[], query: string, fieldsOf: (row: T) => (string | null | undefined | unknown)[]): T[] {
  if (!String(query ?? "").trim()) return rows;
  const scored: { row: T; score: number; i: number }[] = [];
  rows.forEach((row, i) => {
    const score = scoreSearch(query, fieldsOf(row));
    if (score > 0) scored.push({ row, score, i });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.map((s) => s.row);
}

/** "No results for built" text for empty search results. */
export function noResultsText(query: string): string {
  return `No results for "${String(query ?? "").trim()}"`;
}
