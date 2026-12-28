/**
 * Company document lookup for Mandy. Loads invoices, quotes and jobs with
 * house, notes and line items, then filters in memory so "house number 18"
 * still finds a draft that is older than the newest six rows.
 */
import {
  HOUSE_EMBED,
  documentMatches,
  invoiceHaystack,
  invoicePickerLabel,
  jobHaystack,
  jobPickerLabel,
  lineItemSearchPatterns,
  quoteHaystack,
  quotePickerLabel,
  safeSearch,
  extractHouseNo,
} from "./mandyDocumentSearch.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { from: (table: string) => any };

const LOAD = 400;
const PICK = 8;

const INVOICE_COLS = `id, invoice_number, customer_name, customer_id, customer_email, customer_phone, customer_address, status, grand_total, due_date, notes, line_items, quote_id, project_house_id, sent_at, sent_method, issue_date, archived_at, created_at, company_id, ${HOUSE_EMBED}`;
const QUOTE_COLS = `id, quote_number, customer_name, customer_id, status, total, notes, reference_text, client_summary, option_label, public_token, project_house_id, archived_at, created_at, ${HOUSE_EMBED}`;
const JOB_COLS = "id, title, status, scheduled_for, job_type, address, description, quote_id, invoice_id, customer_id, created_at";

function rows(data: unknown): Record<string, unknown>[] {
  if (!data) return [];
  return Array.isArray(data) ? data as Record<string, unknown>[] : [data as Record<string, unknown>];
}

function scoped(q: any, companyId?: string) {
  return companyId ? q.eq("company_id", companyId) : q;
}

async function loadByIds(db: Db, table: string, cols: string, ids: string[], companyId?: string): Promise<Record<string, unknown>[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const { data, error } = await scoped(db.from(table).select(cols).in("id", unique), companyId);
  if (error) return [];
  return rows(data);
}

async function houseIdsForQuery(db: Db, query: string, companyId?: string): Promise<string[]> {
  const house = extractHouseNo(query);
  if (!house) return [];
  const { data } = await scoped(db.from("project_houses").select("id, house_no").ilike("house_no", house), companyId);
  return rows(data).filter((h) => String(h.house_no || "").toUpperCase() === house).map((h) => String(h.id));
}

async function invoiceIdsFromItems(db: Db, query: string): Promise<string[]> {
  const ids = new Set<string>();
  for (const pattern of lineItemSearchPatterns(query)) {
    const like = `%${pattern}%`;
    const { data } = await db.from("invoice_items").select("invoice_id").or(`description.ilike.${like},line_name.ilike.${like},room_label.ilike.${like}`).limit(80);
    for (const row of rows(data)) if (row.invoice_id) ids.add(String(row.invoice_id));
  }
  return [...ids];
}

async function quoteIdsFromItems(db: Db, query: string): Promise<string[]> {
  const ids = new Set<string>();
  for (const pattern of lineItemSearchPatterns(query)) {
    const like = `%${pattern}%`;
    const items = await db.from("quote_items").select("quote_id").or(`item_name.ilike.${like},description.ilike.${like},notes.ilike.${like}`).limit(80);
    for (const row of rows(items.data)) if (row.quote_id) ids.add(String(row.quote_id));
    const areas = await db.from("quote_areas").select("quote_id").or(`name.ilike.${like},description.ilike.${like}`).limit(40);
    for (const row of rows(areas.data)) if (row.quote_id) ids.add(String(row.quote_id));
  }
  return [...ids];
}

async function coverageInvoiceIds(db: Db, houseIds: string[]): Promise<string[]> {
  if (!houseIds.length) return [];
  const { data } = await db.from("invoice_house_coverage").select("invoice_id, note").in("project_house_id", houseIds);
  return rows(data).map((r) => String(r.invoice_id || "")).filter(Boolean);
}

async function extraInvoiceText(db: Db, invoices: Record<string, unknown>[]): Promise<Map<string, string[]>> {
  const extra = new Map<string, string[]>();
  const ids = invoices.map((i) => String(i.id));
  if (!ids.length) return extra;
  const [{ data: items }, { data: coverage }] = await Promise.all([
    db.from("invoice_items").select("invoice_id, description, line_name, room_label").in("invoice_id", ids),
    db.from("invoice_house_coverage").select("invoice_id, note, project_house:project_houses(house_no, project:projects(name))").in("invoice_id", ids),
  ]);
  for (const row of rows(items)) {
    const id = String(row.invoice_id);
    extra.set(id, [...(extra.get(id) || []), String(row.line_name || ""), String(row.description || ""), String(row.room_label || "")]);
  }
  for (const row of rows(coverage)) {
    const id = String(row.invoice_id);
    const house = row.project_house as { house_no?: string; project?: { name?: string } } | null;
    extra.set(id, [...(extra.get(id) || []), String(row.note || ""), house?.house_no ? `House ${house.house_no}` : "", house?.project?.name || ""]);
  }
  const quoteIds = invoices.map((i) => String(i.quote_id || "")).filter(Boolean);
  if (quoteIds.length) {
    const { data: quotes } = await db.from("quotes").select(`id, notes, reference_text, client_summary, ${HOUSE_EMBED}`).in("id", quoteIds);
    const byQuote = new Map(rows(quotes).map((q) => [String(q.id), q]));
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
  const ids = quotes.map((q) => String(q.id));
  if (!ids.length) return extra;
  const [{ data: items }, { data: areas }] = await Promise.all([
    db.from("quote_items").select("quote_id, item_name, description, notes").in("quote_id", ids),
    db.from("quote_areas").select("quote_id, name, description").in("quote_id", ids),
  ]);
  for (const row of rows(items)) {
    const id = String(row.quote_id);
    extra.set(id, [...(extra.get(id) || []), String(row.item_name || ""), String(row.description || ""), String(row.notes || "")]);
  }
  for (const row of rows(areas)) {
    const id = String(row.quote_id);
    extra.set(id, [...(extra.get(id) || []), String(row.name || ""), String(row.description || "")]);
  }
  return extra;
}

async function extraJobText(db: Db, jobs: Record<string, unknown>[]): Promise<Map<string, string[]>> {
  const extra = new Map<string, string[]>();
  const quoteIds = jobs.map((j) => String(j.quote_id || "")).filter(Boolean);
  const invoiceIds = jobs.map((j) => String(j.invoice_id || "")).filter(Boolean);
  const customerIds = jobs.map((j) => String(j.customer_id || "")).filter(Boolean);
  const [quotes, invoices, customers] = await Promise.all([
    quoteIds.length ? db.from("quotes").select(`id, customer_name, notes, reference_text, ${HOUSE_EMBED}`).in("id", quoteIds) : Promise.resolve({ data: [] }),
    invoiceIds.length ? db.from("invoices").select(`id, invoice_number, customer_name, notes, ${HOUSE_EMBED}`).in("id", invoiceIds) : Promise.resolve({ data: [] }),
    customerIds.length ? db.from("customers").select("id, name, company_name").in("id", customerIds) : Promise.resolve({ data: [] }),
  ]);
  const quoteById = new Map(rows(quotes.data).map((q) => [String(q.id), q]));
  const invoiceById = new Map(rows(invoices.data).map((i) => [String(i.id), i]));
  const customerById = new Map(rows(customers.data).map((c) => [String(c.id), c]));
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

export async function searchCompanyInvoices(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const houseIds = await houseIdsForQuery(db, q, companyId);
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : q;
  const [recent, numbered, named, noted, addressed, housed, covered, lined] = await Promise.all([
    scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).order("created_at", { ascending: false }).limit(LOAD), companyId),
    scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("invoice_number", `%${q}%`).limit(40), companyId),
    scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("customer_name", `%${q}%`).limit(40), companyId),
    scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("notes", `%${houseNote}%`).limit(40), companyId),
    scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).ilike("customer_address", `%${q}%`).limit(40), companyId),
    houseIds.length ? scoped(db.from("invoices").select(INVOICE_COLS).is("archived_at", null).in("project_house_id", houseIds), companyId) : Promise.resolve({ data: [] }),
    coverageInvoiceIds(db, houseIds).then((ids) => loadByIds(db, "invoices", INVOICE_COLS, ids, companyId)),
    invoiceIdsFromItems(db, q).then((ids) => loadByIds(db, "invoices", INVOICE_COLS, ids, companyId)),
  ]);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...rows(recent.data), ...rows(numbered.data), ...rows(named.data), ...rows(noted.data), ...rows(addressed.data), ...rows(housed.data), ...covered, ...lined]) {
    if (row.archived_at) continue;
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()];
  const extra = await extraInvoiceText(db, list);
  return list
    .filter((inv) => documentMatches(invoiceHaystack(inv, extra.get(String(inv.id)) || []), q))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, limit);
}

export async function searchCompanyQuotes(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const houseIds = await houseIdsForQuery(db, q, companyId);
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : q;
  const [recent, numbered, named, noted, referenced, housed, lined] = await Promise.all([
    scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).neq("status", "superseded").order("created_at", { ascending: false }).limit(LOAD), companyId),
    scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("quote_number", `%${q}%`).limit(40), companyId),
    scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("customer_name", `%${q}%`).limit(40), companyId),
    scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("notes", `%${houseNote}%`).limit(40), companyId),
    scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).ilike("reference_text", `%${q}%`).limit(40), companyId),
    houseIds.length ? scoped(db.from("quotes").select(QUOTE_COLS).is("archived_at", null).in("project_house_id", houseIds), companyId) : Promise.resolve({ data: [] }),
    quoteIdsFromItems(db, q).then((ids) => loadByIds(db, "quotes", QUOTE_COLS, ids, companyId)),
  ]);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...rows(recent.data), ...rows(numbered.data), ...rows(named.data), ...rows(noted.data), ...rows(referenced.data), ...rows(housed.data), ...lined]) {
    if (row.archived_at || String(row.status || "") === "superseded") continue;
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()];
  const extra = await extraQuoteText(db, list);
  return list
    .filter((quote) => documentMatches(quoteHaystack(quote, extra.get(String(quote.id)) || []), q))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, limit);
}

export async function searchCompanyJobs(db: Db, query: string, limit = PICK, companyId?: string): Promise<Record<string, unknown>[]> {
  const q = safeSearch(query);
  if (q.length < 2) return [];
  const house = extractHouseNo(q);
  const houseNote = house ? `house ${house}` : q;
  const [recent, titled, addressed, described] = await Promise.all([
    scoped(db.from("jobs").select(JOB_COLS).order("created_at", { ascending: false, nullsFirst: false }).limit(LOAD), companyId),
    scoped(db.from("jobs").select(JOB_COLS).ilike("title", `%${houseNote}%`).limit(40), companyId),
    scoped(db.from("jobs").select(JOB_COLS).ilike("address", `%${q}%`).limit(40), companyId),
    scoped(db.from("jobs").select(JOB_COLS).ilike("description", `%${houseNote}%`).limit(40), companyId),
  ]);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...rows(recent.data), ...rows(titled.data), ...rows(addressed.data), ...rows(described.data)]) {
    merged.set(String(row.id), row);
  }
  const list = [...merged.values()];
  const extra = await extraJobText(db, list);
  return list
    .filter((job) => documentMatches(jobHaystack(job, extra.get(String(job.id)) || []), q))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, limit);
}

export { invoicePickerLabel, quotePickerLabel, jobPickerLabel };

export function spokenDocQuery(...parts: unknown[]): string {
  return parts.map((p) => String(p || "").trim()).filter(Boolean).join(" ").trim();
}
