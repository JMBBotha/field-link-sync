/**
 * Company document lookup for Mandy. House, number, client and line-item
 * searches stay on tight bounded queries so "house 18" returns in well under
 * the realtime tool timeout.
 */
import {
  HOUSE_EMBED,
  contentTokens,
  documentMatchScore,
  extractHouseNo,
  fuzzySearchNeedles,
  invoiceHaystack,
  invoicePickerLabel,
  jobHaystack,
  jobPickerLabel,
  docNumberNeedle,
  orIlike,
  quoteHaystack,
  quotePickerLabel,
  safeSearch,
  searchNeedles,
} from "./mandyDocumentSearch.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { from: (table: string) => any };

export const DOCUMENT_HIT_LIMIT = 40;
export const DOCUMENT_HOUSE_LIMIT = 24;
export const DOCUMENT_ITEM_LIMIT = 40;
const PICK = 8;

const INVOICE_COLS = `id, invoice_number, customer_name, customer_id, customer_email, customer_phone, customer_address, status, grand_total, due_date, notes, quote_id, project_house_id, sent_at, sent_method, issue_date, archived_at, created_at, company_id, ${HOUSE_EMBED}`;
const QUOTE_COLS = `id, quote_number, customer_name, customer_id, status, total, notes, reference_text, client_summary, option_label, public_token, project_house_id, archived_at, created_at, ${HOUSE_EMBED}`;
const JOB_COLS = "id, title, status, scheduled_for, job_type, address, description, quote_id, invoice_id, customer_id, created_at";

function rows(data: unknown): Record<string, unknown>[] {
  if (!data) return [];
  return Array.isArray(data) ? data as Record<string, unknown>[] : [data as Record<string, unknown>];
}

function scoped(q: any, companyId?: string) {
  return companyId ? q.eq("company_id", companyId) : q;
}

function queryError(error: { message?: string } | null | undefined, label: string) {
  if (error) throw new Error(error.message || label);
}

async function unwrap(promise: PromiseLike<{ data: unknown; error: { message?: string } | null }>, label: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await promise;
  queryError(error, label);
  return rows(data);
}

async function loadByIds(db: Db, table: string, cols: string, ids: string[], companyId?: string): Promise<Record<string, unknown>[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, DOCUMENT_HIT_LIMIT);
  if (!unique.length) return [];
  return unwrap(scoped(db.from(table).select(cols).in("id", unique).limit(DOCUMENT_HIT_LIMIT), companyId), `Could not load ${table}.`);
}

async function houseIdsForQuery(db: Db, query: string, companyId?: string): Promise<string[]> {
  const house = extractHouseNo(query);
  if (!house) return [];
  try {
    const data = await unwrap(
      scoped(db.from("project_houses").select("id, house_no").ilike("house_no", house).limit(DOCUMENT_HOUSE_LIMIT), companyId),
      "Could not load project houses.",
    );
    return data.filter((h) => String(h.house_no || "").toUpperCase() === house).map((h) => String(h.id));
  } catch {
    return [];
  }
}

async function invoiceIdsFromItems(db: Db, needles: string[]): Promise<string[]> {
  if (!needles.length) return [];
  const data = await unwrap(
    db.from("invoice_items").select("invoice_id").or(orIlike(["description", "line_name", "room_label"], needles)).limit(DOCUMENT_ITEM_LIMIT),
    "Could not search invoice lines.",
  );
  return [...new Set(data.map((row) => String(row.invoice_id || "")).filter(Boolean))];
}

async function quoteIdsFromItems(db: Db, needles: string[]): Promise<string[]> {
  if (!needles.length) return [];
  const [items, areas] = await Promise.all([
    unwrap(db.from("quote_items").select("quote_id").or(orIlike(["item_name", "description", "notes"], needles)).limit(DOCUMENT_ITEM_LIMIT), "Could not search quote lines."),
    unwrap(db.from("quote_areas").select("quote_id").or(orIlike(["name", "description"], needles)).limit(DOCUMENT_ITEM_LIMIT), "Could not search quote areas."),
  ]);
  return [...new Set([...items, ...areas].map((row) => String(row.quote_id || "")).filter(Boolean))];
}

async function coverageInvoiceIds(db: Db, houseIds: string[]): Promise<string[]> {
  if (!houseIds.length) return [];
  const data = await unwrap(
    db.from("invoice_house_coverage").select("invoice_id, note").in("project_house_id", houseIds).limit(DOCUMENT_HIT_LIMIT),
    "Could not load invoice house coverage.",
  );
  return data.map((r) => String(r.invoice_id || "")).filter(Boolean);
}

async function extraInvoiceText(db: Db, invoices: Record<string, unknown>[]): Promise<Map<string, string[]>> {
  const extra = new Map<string, string[]>();
  const ids = invoices.map((i) => String(i.id)).slice(0, DOCUMENT_HIT_LIMIT);
  if (!ids.length) return extra;
  const [items, coverage] = await Promise.all([
    unwrap(db.from("invoice_items").select("invoice_id, description, line_name, room_label").in("invoice_id", ids).limit(120), "Could not load invoice lines."),
    unwrap(db.from("invoice_house_coverage").select("invoice_id, note, project_house:project_houses(house_no, project:projects(name))").in("invoice_id", ids).limit(80), "Could not load invoice coverage."),
  ]);
  for (const row of items) {
    const id = String(row.invoice_id);
    extra.set(id, [...(extra.get(id) || []), String(row.line_name || ""), String(row.description || ""), String(row.room_label || "")]);
  }
  for (const row of coverage) {
    const id = String(row.invoice_id);
    const house = row.project_house as { house_no?: string; project?: { name?: string } } | null;
    extra.set(id, [...(extra.get(id) || []), String(row.note || ""), house?.house_no ? `House ${house.house_no}` : "", house?.project?.name || ""]);
  }
  const quoteIds = invoices.map((i) => String(i.quote_id || "")).filter(Boolean).slice(0, DOCUMENT_HIT_LIMIT);
  if (quoteIds.length) {
    const quotes = await unwrap(
      db.from("quotes").select(`id, notes, reference_text, client_summary, ${HOUSE_EMBED}`).in("id", quoteIds).limit(DOCUMENT_HIT_LIMIT),
      "Could not load linked quotes.",
    );
    const byQuote = new Map(quotes.map((q) => [String(q.id), q]));
    for (const inv of invoices) {
      const q = byQuote.get(String(inv.quote_id || ""));
      if (!q) continue;
      extra.set(String(inv.id), [...(extra.get(String(inv.id)) || []), quoteHaystack(q)]);
    }
  }
  return extra;
}

async function extraQuoteText(db: Db, quotes: Record<string, unknown>[]): Promise<Map<string, string[]>> {
  const extra = new Map<string, string[]>();
  const ids = quotes.map((q) => String(q.id)).slice(0, DOCUMENT_HIT_LIMIT);
  if (!ids.length) return extra;
  const [items, areas] = await Promise.all([
    unwrap(db.from("quote_items").select("quote_id, item_name, description, notes").in("quote_id", ids).limit(120), "Could not load quote lines."),
    unwrap(db.from("quote_areas").select("quote_id, name, description").in("quote_id", ids).limit(80), "Could not load quote areas."),
  ]);
  for (const row of items) {
    const id = String(row.quote_id);
    extra.set(id, [...(extra.get(id) || []), String(row.item_name || ""), String(row.description || ""), String(row.notes || "")]);
  }
  for (const row of areas) {
    const id = String(row.quote_id);
    extra.set(id, [...(extra.get(id) || []), String(row.name || ""), String(row.description || "")]);
  }
  return extra;
}

async function extraJobText(db: Db, jobs: Record<string, unknown>[]): Promise<Map<string, string[]>> {
  const extra = new Map<string, string[]>();
  const quoteIds = jobs.map((j) => String(j.quote_id || "")).filter(Boolean).slice(0, DOCUMENT_HIT_LIMIT);
  const invoiceIds = jobs.map((j) => String(j.invoice_id || "")).filter(Boolean).slice(0, DOCUMENT_HIT_LIMIT);
  const customerIds = jobs.map((j) => String(j.customer_id || "")).filter(Boolean).slice(0, DOCUMENT_HIT_LIMIT);
  const [quotes, invoices, customers] = await Promise.all([
    quoteIds.length ? unwrap(db.from("quotes").select(`id, customer_name, notes, reference_text, ${HOUSE_EMBED}`).in("id", quoteIds).limit(DOCUMENT_HIT_LIMIT), "Could not load job quotes.") : Promise.resolve([]),
    invoiceIds.length ? unwrap(db.from("invoices").select(`id, invoice_number, customer_name, notes, ${HOUSE_EMBED}`).in("id", invoiceIds).limit(DOCUMENT_HIT_LIMIT), "Could not load job invoices.") : Promise.resolve([]),
    customerIds.length ? unwrap(db.from("customers").select("id, name, company_name").in("id", customerIds).limit(DOCUMENT_HIT_LIMIT), "Could not load job clients.") : Promise.resolve([]),
  ]);
  const quoteById = new Map(quotes.map((q) => [String(q.id), q]));
  const invoiceById = new Map(invoices.map((i) => [String(i.id), i]));
  const customerById = new Map(customers.map((c) => [String(c.id), c]));
  for (const job of jobs) {
    const bits: string[] = [];
    const quote = quoteById.get(String(job.quote_id || ""));
    const invoice = invoiceById.get(String(job.invoice_id || ""));
    const customer = customerById.get(String(job.customer_id || ""));
    if (quote) {
      bits.push(quoteHaystack(quote));
      if (!job.project_house && quote.project_house) job.project_house = quote.project_house;
    }
    if (invoice) {
      bits.push(invoiceHaystack(invoice));
      if (!job.project_house && invoice.project_house) job.project_house = invoice.project_house;
    }
    if (customer) bits.push(String(customer.name || ""), String(customer.company_name || ""));
    extra.set(String(job.id), bits);
  }
  return extra;
}

function nameNeedle(query: string): string {
  return contentTokens(query).join(" ");
}

function rankHits(
  list: Record<string, unknown>[],
  extra: Map<string, string[]>,
  haystack: (row: Record<string, unknown>, extra: string[]) => string,
  query: string,
  limit: number,
): Record<string, unknown>[] {
  return list
    .map((row) => ({ row, score: documentMatchScore(haystack(row, extra.get(String(row.id)) || []), query) }))
    .filter((hit) => hit.score >= 0.55)
    .sort((a, b) => b.score - a.score || String(b.row.created_at || "").localeCompare(String(a.row.created_at || "")))
    .slice(0, limit)
    .map((hit) => hit.row);
}

async function recentRows(db: Db, table: string, cols: string, companyId: string | undefined, extraEq?: (q: any) => any): Promise<Record<string, unknown>[]> {
  let q = scoped(db.from(table).select(cols).order("created_at", { ascending: false }).limit(DOCUMENT_HIT_LIMIT), companyId);
  if (extraEq) q = extraEq(q);
  return unwrap(q, `Could not load recent ${table}.`);
}

async function rowsByNeedles(db: Db, table: string, cols: string, columns: string[], needles: string[], companyId: string | undefined, extraEq?: (q: any) => any): Promise<Record<string, unknown>[]> {
  if (!needles.length) return [];
  let q = scoped(db.from(table).select(cols).or(orIlike(columns, needles)).limit(DOCUMENT_HIT_LIMIT), companyId);
  if (extraEq) q = extraEq(q);
  return unwrap(q, `Could not search ${table}.`);
}

export async function searchCompanyInvoices(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : "";
  const needles = searchNeedles(q);
  const named = nameNeedle(q);
  const number = docNumberNeedle(q);
  const houseIds = await houseIdsForQuery(db, q, companyId);
  const [numbered, namedRows, noted, addressed, housed, coveredIds, linedIds] = await Promise.all([
    number || !house
      ? unwrap(scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("invoice_number", `%${number || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search invoices.")
      : Promise.resolve([]),
    named
      ? unwrap(scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("customer_name", `%${named}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search invoices.")
      : Promise.resolve([]),
    unwrap(scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("notes", `%${houseNote || named || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search invoices."),
    named || !house
      ? unwrap(scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("customer_address", `%${named || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search invoices.")
      : Promise.resolve([]),
    houseIds.length
      ? unwrap(scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).in("project_house_id", houseIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search invoices.")
      : Promise.resolve([]),
    coverageInvoiceIds(db, houseIds),
    invoiceIdsFromItems(db, needles),
  ]);
  const [covered, lined] = await Promise.all([
    loadByIds(db, "invoices", INVOICE_COLS, coveredIds, companyId),
    loadByIds(db, "invoices", INVOICE_COLS, linedIds, companyId),
  ]);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...numbered, ...namedRows, ...noted, ...addressed, ...housed, ...covered, ...lined]) {
    if (row.archived_at) continue;
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const extra = await extraInvoiceText(db, list);
  const exact = rankHits(list, extra, invoiceHaystack, q, limit);
  if (exact.length) return exact;
  const fuzzyNeedles = fuzzySearchNeedles(q);
  const live = (query: any) => query.is("archived_at", null);
  const [fuzzyNamed, recent] = await Promise.all([
    rowsByNeedles(db, "invoices", INVOICE_COLS, ["customer_name", "invoice_number", "notes", "customer_address"], fuzzyNeedles, companyId, live),
    recentRows(db, "invoices", INVOICE_COLS, companyId, live),
  ]);
  const fuzzyMerged = new Map<string, Record<string, unknown>>();
  for (const row of [...fuzzyNamed, ...recent]) {
    if (row.archived_at) continue;
    fuzzyMerged.set(String(row.id), row);
  }
  const fuzzyList = [...fuzzyMerged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const fuzzyExtra = await extraInvoiceText(db, fuzzyList);
  return rankHits(fuzzyList, fuzzyExtra, invoiceHaystack, q, limit);
}

export async function searchCompanyQuotes(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : "";
  const needles = searchNeedles(q);
  const named = nameNeedle(q);
  const number = docNumberNeedle(q);
  const houseIds = await houseIdsForQuery(db, q, companyId);
  const [numbered, namedRows, noted, referenced, housed, linedIds] = await Promise.all([
    number || !house
      ? unwrap(scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).neq("status", "superseded").ilike("quote_number", `%${number || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search quotes.")
      : Promise.resolve([]),
    named
      ? unwrap(scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("customer_name", `%${named}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search quotes.")
      : Promise.resolve([]),
    unwrap(scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("notes", `%${houseNote || named || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search quotes."),
    unwrap(scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("reference_text", `%${houseNote || named || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search quotes."),
    houseIds.length
      ? unwrap(scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).in("project_house_id", houseIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search quotes.")
      : Promise.resolve([]),
    quoteIdsFromItems(db, needles),
  ]);
  const lined = await loadByIds(db, "quotes", QUOTE_COLS, linedIds, companyId);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...numbered, ...namedRows, ...noted, ...referenced, ...housed, ...lined]) {
    if (row.archived_at || String(row.status || "") === "superseded") continue;
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const extra = await extraQuoteText(db, list);
  const exact = rankHits(list, extra, quoteHaystack, q, limit);
  if (exact.length) return exact;
  const fuzzyNeedles = fuzzySearchNeedles(q);
  const liveQuote = (query: any) => query.is("archived_at", null).neq("status", "superseded");
  const [fuzzyNamed, recent] = await Promise.all([
    rowsByNeedles(db, "quotes", QUOTE_COLS, ["customer_name", "quote_number", "notes", "reference_text"], fuzzyNeedles, companyId, liveQuote),
    recentRows(db, "quotes", QUOTE_COLS, companyId, liveQuote),
  ]);
  const fuzzyMerged = new Map<string, Record<string, unknown>>();
  for (const row of [...fuzzyNamed, ...recent]) {
    if (row.archived_at || String(row.status || "") === "superseded") continue;
    fuzzyMerged.set(String(row.id), row);
  }
  const fuzzyList = [...fuzzyMerged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const fuzzyExtra = await extraQuoteText(db, fuzzyList);
  return rankHits(fuzzyList, fuzzyExtra, quoteHaystack, q, limit);
}

export async function searchCompanyJobs(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : "";
  const named = nameNeedle(q);
  const needle = houseNote || named || q;
  const houseIds = await houseIdsForQuery(db, q, companyId);
  const [titled, addressed, described, housedInvoices, housedQuotes] = await Promise.all([
    unwrap(scoped(db.from("jobs").select(JOB_COLS).ilike("title", `%${needle}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs."),
    unwrap(scoped(db.from("jobs").select(JOB_COLS).ilike("address", `%${named || q}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs."),
    unwrap(scoped(db.from("jobs").select(JOB_COLS).ilike("description", `%${needle}%`).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs."),
    houseIds.length
      ? unwrap(scoped(db.from("invoices").select("id").is("archived_at", null).in("project_house_id", houseIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs.")
      : Promise.resolve([]),
    houseIds.length
      ? unwrap(scoped(db.from("quotes").select("id").is("archived_at", null).in("project_house_id", houseIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs.")
      : Promise.resolve([]),
  ]);
  const invoiceIds = housedInvoices.map((r) => String(r.id));
  const quoteIds = housedQuotes.map((r) => String(r.id));
  const [byInvoice, byQuote] = await Promise.all([
    invoiceIds.length ? unwrap(scoped(db.from("jobs").select(JOB_COLS).in("invoice_id", invoiceIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs.") : Promise.resolve([]),
    quoteIds.length ? unwrap(scoped(db.from("jobs").select(JOB_COLS).in("quote_id", quoteIds).limit(DOCUMENT_HIT_LIMIT), companyId), "Could not search jobs.") : Promise.resolve([]),
  ]);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...titled, ...addressed, ...described, ...byInvoice, ...byQuote]) {
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const extra = await extraJobText(db, list);
  const exact = rankHits(list, extra, jobHaystack, q, limit);
  if (exact.length) return exact;
  const fuzzyNeedles = fuzzySearchNeedles(q);
  const [fuzzyNamed, recent] = await Promise.all([
    rowsByNeedles(db, "jobs", JOB_COLS, ["title", "address", "description"], fuzzyNeedles, companyId),
    recentRows(db, "jobs", JOB_COLS, companyId),
  ]);
  const fuzzyMerged = new Map<string, Record<string, unknown>>();
  for (const row of [...fuzzyNamed, ...recent]) fuzzyMerged.set(String(row.id), row);
  const fuzzyList = [...fuzzyMerged.values()].slice(0, DOCUMENT_HIT_LIMIT);
  const fuzzyExtra = await extraJobText(db, fuzzyList);
  return rankHits(fuzzyList, fuzzyExtra, jobHaystack, q, limit);
}

export { invoicePickerLabel, quotePickerLabel, jobPickerLabel };

export function spokenDocQuery(...parts: unknown[]): string {
  return parts.map((p) => String(p || "").trim()).filter(Boolean).join(" ").trim();
}
