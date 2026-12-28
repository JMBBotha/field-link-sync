/**
 * Company-scoped Mandy assistant tools. Every query uses the caller's own
 * Supabase client (user JWT + RLS). company_id is taken from the server
 * context, never from the model or the browser.
 */
import {
  assistantToolAllowed,
  isArgCheckError,
  isAssistantWriteTool,
  pendingSummary,
  validateToolArgs,
  wrapUntrustedToolResult,
  type AssistantTool,
  type AssistantWriteTool,
  type MandyTierName,
} from "./mandyGuard.ts";
import { searchCompanyInvoices, searchCompanyJobs, searchCompanyQuotes } from "./mandyDocumentLookup.ts";
import { houseOrSiteLabel, invoicePickerLabel, quotePickerLabel } from "./mandyDocumentSearch.ts";

export type QueryResult<T = Record<string, unknown>> = {
  data: T[] | T | null;
  error: { message: string } | null;
};

export type UserDb = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type AssistantCtx = {
  userId: string;
  companyId: string;
  companyName: string;
  tier: MandyTierName;
  isPlatformOwner: boolean;
};

export type RichShare = {
  kind: "quote" | "invoice" | "draft";
  quoteId?: string;
  invoiceId?: string;
  customerId?: string | null;
  publicToken?: string | null;
  clientPath?: string | null;
  previewHref?: string | null;
  email?: string | null;
  phone?: string | null;
  recipient?: string | null;
  subject?: string | null;
  body?: string | null;
  emailReady: boolean;
  whatsappReady: boolean;
  emailSetupHint?: string | null;
  whatsappSetupHint?: string | null;
};

export type RichCard = {
  kind: "client" | "quote" | "job" | "invoice" | "holes" | "cash" | "catalogue" | "today" | "status" | "draft";
  id?: string;
  title: string;
  subtitle?: string;
  meta?: string;
  amount?: string;
  status?: string;
  href?: string;
  badge?: string;
  date?: string;
  lines?: string[];
  share?: RichShare;
};

export type ToolOutcome = {
  ok: boolean;
  message: string;
  cards: RichCard[];
  data?: Record<string, unknown>;
  pending?: { tool: AssistantWriteTool; args: Record<string, unknown>; summary: string };
  modelText: string;
};

const money = (n: unknown) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "R0";
  return `R${v.toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

const dayLabel = (iso: unknown) => {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (Number.isNaN(+d)) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
};

async function quoteLines(db: UserDb, quoteId: string): Promise<string[]> {
  const { data } = await db.from("quote_items").select("item_name, quantity, total_price, parent_item_id, sort_order").eq("quote_id", quoteId).order("sort_order");
  const list = rows(data as Record<string, unknown>[] | null);
  return list
    .filter((row) => !row.parent_item_id)
    .slice(0, 8)
    .map((row) => {
      const qty = Number(row.quantity) || 1;
      const amount = row.total_price != null ? ` · ${money(row.total_price)}` : "";
      return `${qty} × ${row.item_name || "Line"}${amount}`;
    });
}

function invoiceLines(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw as Array<{ description?: string; item_name?: string; quantity?: number; amount?: number }> : [];
  return list.slice(0, 8).map((line) => {
    const qty = Number(line.quantity) || 1;
    const label = line.description || line.item_name || "Line";
    const amount = line.amount != null ? ` · ${money(line.amount)}` : "";
    return `${qty} × ${label}${amount}`;
  });
}

const todayJhb = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });

function rows<T>(data: T[] | T | null): T[] {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
}

function fail(message: string): ToolOutcome {
  return { ok: false, message, cards: [], modelText: wrapUntrustedToolResult("error", { ok: false, message }) };
}

function ok(tool: string, message: string, cards: RichCard[], data?: Record<string, unknown>): ToolOutcome {
  return { ok: true, message, cards, data, modelText: wrapUntrustedToolResult(tool, { ok: true, message, cards, data: data ?? null }) };
}

async function scopedSelect(
  db: UserDb,
  table: string,
  columns: string,
  companyId: string,
  tweak?: (q: any) => any,
): Promise<{ data: Record<string, unknown>[]; error: string | null }> {
  let q = db.from(table).select(columns).eq("company_id", companyId);
  if (tweak) q = tweak(q);
  const { data, error } = await q;
  if (error) return { data: [], error: error.message };
  return { data: rows(data as Record<string, unknown>[] | Record<string, unknown> | null), error: null };
}

export async function loadTodaySummary(db: UserDb, ctx: AssistantCtx): Promise<ToolOutcome> {
  const day = todayJhb();
  const [leads, quotes, jobs, invoices] = await Promise.all([
    scopedSelect(db, "leads", "id, customer_name, lead_status, created_at, archived_at", ctx.companyId, (q) =>
      q.is("archived_at", null).in("lead_status", ["new", "quoted", "waiting", "follow_up"]).limit(40)),
    scopedSelect(db, "quotes", "id, quote_number, customer_name, status, total, followup_next_at, archived_at", ctx.companyId, (q) =>
      q.is("archived_at", null).limit(80)),
    scopedSelect(db, "jobs", "id, title, status, scheduled_for, quote_id, job_type", ctx.companyId, (q) =>
      q.gte("scheduled_for", `${day}T00:00:00`).lt("scheduled_for", `${day}T23:59:59`).limit(40)),
    scopedSelect(db, "invoices", "id, invoice_number, customer_name, status, grand_total, quote_id, archived_at", ctx.companyId, (q) =>
      q.is("archived_at", null).limit(80)),
  ]);

  const pendingLeads = leads.data.length;
  const overdueFollowups = quotes.data.filter((q) => {
    const next = String(q.followup_next_at || "");
    return next && next.slice(0, 10) < day && !["accepted", "declined", "cancelled"].includes(String(q.status || "").toLowerCase());
  }).length;
  const jobsToday = jobs.data.length;
  const paidQuotes = quotes.data.filter((q) => String(q.status || "").toLowerCase() === "accepted");
  const paidIds = new Set(
    invoices.data
      .filter((i) => String(i.status || "").toLowerCase() === "paid")
      .map((i) => String(i.quote_id || "")),
  );
  const paidAwaiting = paidQuotes.filter((q) => paidIds.has(String(q.id))).length;

  let holes = 0;
  if (ctx.tier === "admin" || ctx.tier === "office") {
    const rpc = await db.rpc("admin_housekeeping_summary");
    if (!rpc.error && rpc.data && typeof rpc.data === "object") {
      const summary = rpc.data as { totalOpen?: number; total_open?: number };
      holes = Number(summary.totalOpen ?? summary.total_open ?? 0) || 0;
    }
  }

  const today = {
    pending_leads: pendingLeads,
    overdue_followups: overdueFollowups,
    jobs_today: jobsToday,
    paid_awaiting_review: paidAwaiting,
    open_holes: holes,
  };

  const cards: RichCard[] = [
    { kind: "today", title: "Today", subtitle: `${pendingLeads} pending leads · ${jobsToday} jobs today`, meta: `${overdueFollowups} overdue follow-ups · ${paidAwaiting} paid quotes to review · ${holes} open holes` },
  ];

  let nudge: Record<string, unknown> | null = null;
  if (overdueFollowups > 0) {
    const hit = quotes.data.find((q) => {
      const next = String(q.followup_next_at || "");
      return next && next.slice(0, 10) < day;
    });
    nudge = {
      kind: "followup",
      title: "Overdue follow-up",
      body: hit ? `${hit.customer_name || "A client"} · ${hit.quote_number || "quote"}` : "A quote follow-up is overdue.",
      action: "Review",
      href: hit ? `/admin/estimates/${hit.id}` : "/admin/quotes",
    };
  } else if (paidAwaiting > 0) {
    const hit = paidQuotes.find((q) => paidIds.has(String(q.id)));
    nudge = {
      kind: "paid_review",
      title: "Paid in full — step review",
      body: hit ? `${hit.customer_name || "Client"} · ${hit.quote_number || "quote"}` : "A paid quote is ready for review.",
      action: "Review",
      href: hit ? `/admin/estimates/${hit.id}` : "/admin",
    };
  }

  return ok("today_summary", "Today's company summary.", cards, { today, nudge });
}

async function searchCustomers(db: UserDb, ctx: AssistantCtx, query: string, limit: number, latest = false): Promise<ToolOutcome> {
  if (latest) {
    const latestRows = await scopedSelect(db, "customers", "id, name, first_name, last_name, company_name, phone, email, city, notes, status, updated_at", ctx.companyId, (q) =>
      q.order("updated_at", { ascending: false }).limit(1));
    if (latestRows.error) return fail(latestRows.error);
    const cards: RichCard[] = latestRows.data.map((c) => ({
      kind: "client",
      id: String(c.id),
      title: String(c.name || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company_name || "Client"),
      subtitle: [c.city, c.phone].filter(Boolean).join(" · "),
      href: `/admin/customers/${c.id}`,
    }));
    return ok("search_customers", cards.length ? `Here is ${cards[0].title}.` : "No clients found.", cards, { customers: latestRows.data });
  }
  const rpc = await db.rpc("search_customers", { search_term: query, max_results: limit });
  let list = rows(rpc.data as Record<string, unknown>[] | null);
  if (rpc.error || !list.length) {
    const fallback = await scopedSelect(db, "customers", "id, name, first_name, last_name, company_name, phone, email, city, notes, status", ctx.companyId, (q) =>
      q.ilike("name", `%${query.replace(/[%_]/g, "")}%`).limit(limit));
    if (fallback.error) return fail(fallback.error);
    list = fallback.data;
  }
  const cards: RichCard[] = list.slice(0, limit).map((c) => ({
    kind: "client",
    id: String(c.id),
    title: String(c.name || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company_name || "Client"),
    subtitle: [c.city, c.phone].filter(Boolean).join(" · "),
    href: `/admin/customers/${c.id}`,
  }));
  return ok("search_customers", cards.length ? `${cards.length} client${cards.length === 1 ? "" : "s"} found.` : `No client matching ${query}.`, cards, { customers: list });
}

async function getCustomer(db: UserDb, ctx: AssistantCtx, customerId: string): Promise<ToolOutcome> {
  const { data, error } = await scopedSelect(db, "customers", "id, name, phone, email, city, notes, status, company_name", ctx.companyId, (q) =>
    q.eq("id", customerId).maybeSingle());
  if (error) return fail(error);
  const row = data[0];
  if (!row) return fail("That client is not in this company.");
  return ok("get_customer", String(row.name || "Client"), [{
    kind: "client",
    id: String(row.id),
    title: String(row.name || "Client"),
    subtitle: [row.city, row.phone].filter(Boolean).join(" · "),
    meta: row.notes ? String(row.notes).slice(0, 180) : undefined,
    href: `/admin/customers/${row.id}`,
  }], { customer: row });
}

async function companyShareSettings(db: UserDb, ctx: AssistantCtx): Promise<{ emailReady: boolean; whatsappReady: boolean; emailSetupHint: string | null; whatsappSetupHint: string | null }> {
  const { data } = await db.from("company_profiles").select("email, whatsapp").eq("company_id", ctx.companyId).eq("is_default", true).maybeSingle();
  const row = (data || {}) as { email?: string | null; whatsapp?: string | null };
  const emailReady = Boolean(row.email);
  const whatsappReady = Boolean(row.whatsapp);
  return {
    emailReady,
    whatsappReady,
    emailSetupHint: emailReady ? null : "Email settings need setup. Email opens your mail app until company mail is ready.",
    whatsappSetupHint: whatsappReady ? null : "WhatsApp settings need setup. WhatsApp opens on this phone until the company number is saved.",
  };
}

async function customerContact(db: UserDb, ctx: AssistantCtx, customerId: unknown): Promise<{ email: string | null; phone: string | null; name: string | null }> {
  if (!customerId) return { email: null, phone: null, name: null };
  const { data } = await scopedSelect(db, "customers", "id, name, email, phone", ctx.companyId, (q) => q.eq("id", customerId).maybeSingle());
  const row = data[0] || {};
  return { email: row.email ? String(row.email) : null, phone: row.phone ? String(row.phone) : null, name: row.name ? String(row.name) : null };
}

async function quoteShareCard(db: UserDb, ctx: AssistantCtx, row: Record<string, unknown>): Promise<RichCard> {
  const settings = await companyShareSettings(db, ctx);
  const contact = await customerContact(db, ctx, row.customer_id);
  const token = row.public_token ? String(row.public_token) : null;
  const name = String(row.customer_name || contact.name || "Client");
  const number = String(row.quote_number || "Quote");
  const site = houseOrSiteLabel(row as { project_house?: { house_no?: string | null; notes?: string | null; project?: { name?: string | null } | null } | null; notes?: unknown });
  const lines = await quoteLines(db, String(row.id));
  return {
    kind: "quote",
    id: String(row.id),
    title: number,
    subtitle: [name, site].filter(Boolean).join(" · "),
    amount: money(row.total),
    status: String(row.status || ""),
    date: dayLabel(row.created_at),
    lines,
    href: `/admin/estimates/${row.id}`,
    share: {
      kind: "quote",
      quoteId: String(row.id),
      customerId: row.customer_id ? String(row.customer_id) : null,
      publicToken: token,
      clientPath: token ? `/quote/${token}` : null,
      previewHref: `/admin/estimates/${row.id}`,
      email: contact.email,
      phone: contact.phone,
      recipient: name,
      subject: `Your quote ${number}`,
      body: `Hi ${name}, your quote ${number} for ${money(row.total)} is ready.`,
      ...settings,
    },
  };
}

async function invoiceShareCard(db: UserDb, ctx: AssistantCtx, row: Record<string, unknown>): Promise<RichCard> {
  const settings = await companyShareSettings(db, ctx);
  const contact = await customerContact(db, ctx, row.customer_id);
  const name = String(row.customer_name || contact.name || "Client");
  const number = String(row.invoice_number || "Invoice");
  const site = houseOrSiteLabel(row as { project_house?: { house_no?: string | null; notes?: string | null; project?: { name?: string | null } | null } | null; notes?: unknown; line_items?: unknown });
  const email = row.customer_email ? String(row.customer_email) : contact.email;
  const phone = row.customer_phone ? String(row.customer_phone) : contact.phone;
  return {
    kind: "invoice",
    id: String(row.id),
    title: number,
    subtitle: [name, site].filter(Boolean).join(" · "),
    amount: money(row.grand_total),
    status: String(row.status || ""),
    date: dayLabel(row.issue_date || row.created_at),
    lines: invoiceLines(row.line_items),
    meta: row.amount_due != null ? `Balance ${money(row.amount_due)}` : undefined,
    href: `/admin/invoices/${row.id}`,
    share: {
      kind: "invoice",
      invoiceId: String(row.id),
      customerId: row.customer_id ? String(row.customer_id) : null,
      previewHref: `/admin/invoices/${row.id}`,
      clientPath: `/admin/invoices/${row.id}`,
      email,
      phone,
      recipient: name,
      subject: `Invoice ${number}`,
      body: `Hi ${name}, invoice ${number} for ${money(row.grand_total)} is ready.`,
      ...settings,
    },
  };
}

async function searchQuotes(db: UserDb, ctx: AssistantCtx, query: string, limit: number, latest = false): Promise<ToolOutcome> {
  if (latest) {
    const { data, error } = await scopedSelect(
      db, "quotes", "id, quote_number, customer_name, customer_id, status, total, public_token, archived_at, created_at, notes, project_house_id", ctx.companyId,
      (q) => q.is("archived_at", null).neq("status", "superseded").order("created_at", { ascending: false }).limit(1),
    );
    if (error) return fail(error);
    const cards: RichCard[] = [];
    for (const q of data) cards.push(await quoteShareCard(db, ctx, q));
    return ok("search_quotes", cards.length ? `Here is ${cards[0].title}${cards[0].subtitle ? ` for ${cards[0].subtitle}` : ""}.` : "No quotes found.", cards, { quotes: data });
  }
  let data: Record<string, unknown>[] = [];
  try {
    data = await searchCompanyQuotes(db, query, limit, ctx.companyId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not search quotes.");
  }
  const cards: RichCard[] = [];
  for (const q of data) cards.push(await quoteShareCard(db, ctx, q));
  const labels = data.map((q) => quotePickerLabel(q));
  return ok("search_quotes", cards.length ? `${cards.length} quote${cards.length === 1 ? "" : "s"} found. Tap a card to open, copy, email or WhatsApp.` : `No quote matching ${query}.`, cards, { quotes: data, labels });
}

async function getQuote(db: UserDb, ctx: AssistantCtx, quoteId: string): Promise<ToolOutcome> {
  const { data, error } = await scopedSelect(db, "quotes", "id, quote_number, customer_name, customer_id, status, total, notes, public_token, archived_at, created_at", ctx.companyId, (q) =>
    q.eq("id", quoteId).maybeSingle());
  if (error) return fail(error);
  const row = data[0];
  if (!row) return fail("That quote is not in this company.");
  const card = await quoteShareCard(db, ctx, row);
  if (row.notes) card.meta = String(row.notes).slice(0, 180);
  return ok("get_quote", String(row.quote_number || "Quote"), [card], { quote: row });
}

async function searchInvoices(db: UserDb, ctx: AssistantCtx, query: string, limit: number, latest = false, sent = false): Promise<ToolOutcome> {
  if (latest) {
    const { data, error } = await scopedSelect(
      db, "invoices", "id, invoice_number, customer_name, customer_id, customer_email, customer_phone, status, grand_total, archived_at, created_at, issue_date, line_items, sent_at, notes, project_house_id", ctx.companyId,
      (q) => {
        let next = q.is("archived_at", null);
        if (sent) next = next.not("sent_at", "is", null).order("sent_at", { ascending: false });
        else next = next.order("created_at", { ascending: false });
        return next.limit(1);
      },
    );
    if (error) return fail(error);
    let list = data;
    if (sent && !list.length) {
      const fallback = await scopedSelect(
        db, "invoices", "id, invoice_number, customer_name, customer_id, customer_email, customer_phone, status, grand_total, archived_at, created_at, issue_date, line_items, sent_at, notes, project_house_id", ctx.companyId,
        (q) => q.is("archived_at", null).order("created_at", { ascending: false }).limit(1),
      );
      if (fallback.error) return fail(fallback.error);
      list = fallback.data;
    }
    const cards: RichCard[] = [];
    for (const i of list) cards.push(await invoiceShareCard(db, ctx, i));
    return ok("search_invoices", cards.length ? `Here is ${cards[0].title}${cards[0].subtitle ? ` for ${cards[0].subtitle}` : ""}.` : "No invoices found.", cards, { invoices: list });
  }
  let list: Record<string, unknown>[] = [];
  try {
    list = await searchCompanyInvoices(db, query, limit, ctx.companyId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not search invoices.");
  }
  const cards: RichCard[] = [];
  for (const i of list) cards.push(await invoiceShareCard(db, ctx, i));
  const labels = list.map((i) => invoicePickerLabel(i));
  return ok("search_invoices", cards.length ? `${cards.length} invoice${cards.length === 1 ? "" : "s"} found. Tap a card to open, copy, email or WhatsApp.` : `No invoice matching ${query}.`, cards, { invoices: list, labels });
}

async function getInvoice(db: UserDb, ctx: AssistantCtx, invoiceId: string): Promise<ToolOutcome> {
  const { data, error } = await scopedSelect(db, "invoices", "id, invoice_number, customer_name, customer_id, customer_email, customer_phone, status, grand_total, notes, created_at, issue_date, line_items", ctx.companyId, (q) =>
    q.eq("id", invoiceId).maybeSingle());
  if (error) return fail(error);
  const row = data[0];
  if (!row) return fail("That invoice is not in this company.");
  return ok("get_invoice", String(row.invoice_number || "Invoice"), [await invoiceShareCard(db, ctx, row)], { invoice: row });
}

async function prepareQuoteShare(db: UserDb, ctx: AssistantCtx, quoteId: string): Promise<ToolOutcome> {
  return getQuote(db, ctx, quoteId);
}

async function prepareInvoiceShare(db: UserDb, ctx: AssistantCtx, invoiceId: string): Promise<ToolOutcome> {
  return getInvoice(db, ctx, invoiceId);
}

async function draftMessage(db: UserDb, ctx: AssistantCtx, args: Record<string, unknown>): Promise<ToolOutcome> {
  const settings = await companyShareSettings(db, ctx);
  let email = args.email ? String(args.email) : null;
  let phone = args.phone ? String(args.phone) : null;
  let recipient = args.recipient ? String(args.recipient) : null;
  if (args.customer_id) {
    const contact = await customerContact(db, ctx, args.customer_id);
    email = email || contact.email;
    phone = phone || contact.phone;
    recipient = recipient || contact.name;
  }
  const card: RichCard = {
    kind: "draft",
    title: String(args.subject || "Draft message"),
    subtitle: recipient || email || phone || "No recipient yet",
    meta: String(args.body),
    share: {
      kind: "draft",
      customerId: args.customer_id ? String(args.customer_id) : null,
      email,
      phone,
      recipient,
      subject: String(args.subject || "Message from Field Lynk"),
      body: String(args.body),
      ...settings,
    },
  };
  return ok("draft_message", "Draft ready. Review it, then tap Copy, Email or WhatsApp. Nothing has been sent.", [card], { draft: card.share });
}

async function searchJobs(db: UserDb, ctx: AssistantCtx, query: string, limit: number, latest = false): Promise<ToolOutcome> {
  if (latest) {
    const { data, error } = await scopedSelect(
      db, "jobs", "id, title, status, scheduled_for, job_type, address, created_at", ctx.companyId,
      (q) => q.order("created_at", { ascending: false }).limit(1),
    );
    if (error) return fail(error);
    const cards: RichCard[] = data.map((j) => ({
      kind: "job",
      id: String(j.id),
      title: String(j.title || "Job"),
      subtitle: [j.status, j.scheduled_for ? String(j.scheduled_for).slice(0, 10) : null].filter(Boolean).join(" · "),
      href: `/admin/jobs/${j.id}`,
    }));
    return ok("search_jobs", cards.length ? `Here is ${cards[0].title}.` : "No jobs found.", cards, { jobs: data });
  }
  let data: Record<string, unknown>[] = [];
  try {
    data = await searchCompanyJobs(db, query, limit, ctx.companyId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not search jobs.");
  }
  const cards: RichCard[] = data.map((j) => ({
    kind: "job",
    id: String(j.id),
    title: String(j.title || "Job"),
    subtitle: [houseOrSiteLabel(j as { title?: unknown; address?: unknown }), j.status, j.scheduled_for ? String(j.scheduled_for).slice(0, 10) : null].filter(Boolean).join(" · "),
    href: `/admin/jobs/${j.id}`,
  }));
  return ok("search_jobs", cards.length ? `${cards.length} job${cards.length === 1 ? "" : "s"} found.` : `No job matching ${query}.`, cards, { jobs: data });
}

async function getJob(db: UserDb, ctx: AssistantCtx, jobId: string): Promise<ToolOutcome> {
  const { data, error } = await scopedSelect(db, "jobs", "id, title, status, scheduled_for, job_type, quote_id, project_house_id, description", ctx.companyId, (q) =>
    q.eq("id", jobId).maybeSingle());
  if (error) return fail(error);
  const row = data[0];
  if (!row) return fail("That job is not in this company.");
  return ok("get_job", String(row.title || "Job"), [{
    kind: "job",
    id: String(row.id),
    title: String(row.title || "Job"),
    subtitle: [row.status, row.scheduled_for ? String(row.scheduled_for).slice(0, 10) : null].filter(Boolean).join(" · "),
    meta: row.description ? String(row.description).slice(0, 180) : undefined,
    href: `/admin/jobs/${row.id}`,
  }], { job: row });
}

async function searchSupplierDocs(db: UserDb, ctx: AssistantCtx, query: string, limit: number): Promise<ToolOutcome> {
  const safe = query.replace(/[%_]/g, "");
  const { data, error } = await scopedSelect(
    db, "supplier_job_documents", "id, doc_type, doc_number, supplier_name, file_name, doc_date", ctx.companyId,
    (q) => q.or(`doc_number.ilike.%${safe}%,supplier_name.ilike.%${safe}%,file_name.ilike.%${safe}%`).limit(limit),
  );
  if (error) return fail(error);
  const cards: RichCard[] = data.map((d) => ({
    kind: "status",
    id: String(d.id),
    title: String(d.doc_number || d.file_name || "Supplier document"),
    subtitle: [d.supplier_name, d.doc_type].filter(Boolean).join(" · "),
  }));
  return ok("search_supplier_docs", cards.length ? `${cards.length} document${cards.length === 1 ? "" : "s"} found.` : `No supplier document matching ${query}.`, cards, { documents: data });
}

async function searchCatalogue(db: UserDb, query: string, limit: number): Promise<ToolOutcome> {
  const safe = query.replace(/[%_]/g, "");
  const { data, error } = await db.from("live_supplier_products")
    .select("id, description, brand, product_code, calculated_price, category")
    .ilike("description", `%${safe}%`)
    .limit(limit);
  if (error) {
    const fallback = await db.from("supplier_products")
      .select("id, description, brand, product_code, calculated_price, category, archived, is_active")
      .eq("archived", false)
      .ilike("description", `%${safe}%`)
      .limit(limit);
    if (fallback.error) return fail(fallback.error.message);
    const list = rows(fallback.data as Record<string, unknown>[] | null);
    return catalogueOutcome(list);
  }
  return catalogueOutcome(rows(data as Record<string, unknown>[] | null));
}

function catalogueOutcome(list: Record<string, unknown>[]): ToolOutcome {
  const cards: RichCard[] = list.map((p) => ({
    kind: "catalogue",
    id: String(p.id),
    title: String(p.description || p.product_code || "Product"),
    subtitle: [p.brand, p.product_code].filter(Boolean).join(" · "),
    amount: p.calculated_price != null ? money(p.calculated_price) : undefined,
  }));
  return ok("search_catalogue", cards.length ? `${cards.length} catalogue match${cards.length === 1 ? "" : "es"}.` : "No catalogue match.", cards, { products: list });
}

async function cashOnHand(db: UserDb, ctx: AssistantCtx): Promise<ToolOutcome> {
  const { data, error } = await scopedSelect(db, "cf_bank_balances", "id, account_id, as_of, balance, note", ctx.companyId, (q) =>
    q.order("as_of", { ascending: false }).limit(12));
  if (error) return fail(error);
  const latestByAccount = new Map<string, Record<string, unknown>>();
  for (const row of data) {
    const key = String(row.account_id);
    if (!latestByAccount.has(key)) latestByAccount.set(key, row);
  }
  const latest = [...latestByAccount.values()];
  const total = latest.reduce((sum, row) => sum + (Number(row.balance) || 0), 0);
  return ok("cash_on_hand", `Cash on hand ${money(total)}.`, [{
    kind: "cash",
    title: "Cash on hand",
    amount: money(total),
    subtitle: latest[0] ? `As of ${String(latest[0].as_of).slice(0, 10)}` : "No bank balance recorded yet",
  }], { total, balances: latest });
}

async function housekeeping(db: UserDb, ctx: AssistantCtx): Promise<ToolOutcome> {
  if (ctx.tier !== "admin" && ctx.tier !== "office") return fail("No Open Holes is for office and admin.");
  const rpc = await db.rpc("admin_housekeeping_summary");
  if (rpc.error) return fail(rpc.error.message);
  const summary = (rpc.data && typeof rpc.data === "object" ? rpc.data : {}) as Record<string, unknown>;
  const total = Number(summary.totalOpen ?? summary.total_open ?? 0) || 0;
  return ok("housekeeping_summary", `No Open Holes: ${total} open.`, [{
    kind: "holes",
    title: "No Open Holes",
    subtitle: `${total} open housekeeping items`,
    href: "/admin",
    badge: String(total),
  }], { summary });
}

export async function runReadTool(db: UserDb, ctx: AssistantCtx, name: string, rawArgs: unknown): Promise<ToolOutcome> {
  if (!assistantToolAllowed(ctx.tier, name) || isAssistantWriteTool(name)) return fail("That action is not available.");
  const checked = validateToolArgs(name, rawArgs);
  if (isArgCheckError(checked)) return fail(checked.error);
  const args = checked.args;
  switch (name as AssistantTool) {
    case "today_summary":
    case "morning_brief":
      return loadTodaySummary(db, ctx);
    case "search_customers":
      return searchCustomers(db, ctx, String(args.query || ""), Number(args.limit), args.latest === true);
    case "get_customer":
      return getCustomer(db, ctx, String(args.customer_id));
    case "search_quotes":
      return searchQuotes(db, ctx, String(args.query || ""), Number(args.limit), args.latest === true);
    case "get_quote":
      return getQuote(db, ctx, String(args.quote_id));
    case "search_invoices":
      return searchInvoices(db, ctx, String(args.query || ""), Number(args.limit), args.latest === true, args.sent === true);
    case "get_invoice":
      return getInvoice(db, ctx, String(args.invoice_id));
    case "search_jobs":
      return searchJobs(db, ctx, String(args.query || ""), Number(args.limit), args.latest === true);
    case "get_job":
      return getJob(db, ctx, String(args.job_id));
    case "search_supplier_docs":
      return searchSupplierDocs(db, ctx, String(args.query), Number(args.limit));
    case "search_catalogue":
      return searchCatalogue(db, String(args.query), Number(args.limit));
    case "cash_on_hand":
      return cashOnHand(db, ctx);
    case "housekeeping_summary":
      return housekeeping(db, ctx);
    case "prepare_quote_share":
      return prepareQuoteShare(db, ctx, String(args.quote_id));
    case "prepare_invoice_share":
      return prepareInvoiceShare(db, ctx, String(args.invoice_id));
    case "draft_message":
      return draftMessage(db, ctx, args);
    default:
      return fail("That action is not available.");
  }
}

/** LLM write calls stop here. Nothing is mutated until confirm. */
export function prepareWrite(ctx: AssistantCtx, name: string, rawArgs: unknown): ToolOutcome {
  if (!assistantToolAllowed(ctx.tier, name) || !isAssistantWriteTool(name)) return fail("That action is not available.");
  const checked = validateToolArgs(name, rawArgs);
  if (isArgCheckError(checked)) return fail(checked.error);
  const summary = pendingSummary(name, checked.args);
  return {
    ok: true,
    message: summary,
    cards: [],
    pending: { tool: name, args: checked.args, summary },
    modelText: wrapUntrustedToolResult(name, { awaiting_confirmation: true, summary, executed: false }),
  };
}

function jobNeedsUnitDocs(job: { job_type?: unknown; quote_id?: unknown; project_house_id?: unknown }): boolean {
  const t = String(job.job_type || "").toLowerCase();
  if (["service", "service_call", "repair", "maintenance"].includes(t)) return false;
  if (t === "installation" || t === "install") return true;
  if (job.project_house_id) return true;
  if (job.quote_id) return true;
  return false;
}

export async function runConfirmedWrite(db: UserDb, ctx: AssistantCtx, name: AssistantWriteTool, args: Record<string, unknown>): Promise<ToolOutcome> {
  if (!assistantToolAllowed(ctx.tier, name)) return fail("That action is not available.");
  const checked = validateToolArgs(name, args);
  if (isArgCheckError(checked)) return fail(checked.error);
  const a = checked.args;

  if (name === "create_customer") {
    const payload = {
      name: a.name,
      phone: a.phone,
      email: a.email,
      city: a.city,
      notes: a.notes,
      company_id: ctx.companyId,
      created_by: ctx.userId,
      status: "active",
    };
    const { data, error } = await db.from("customers").insert(payload).select("id, name, phone").maybeSingle();
    if (error) return fail(error.message);
    const row = data as Record<string, unknown> | null;
    if (!row?.id) return fail("The client was not created.");
    return ok("create_customer", `Created ${row.name}.`, [{
      kind: "client", id: String(row.id), title: String(row.name), subtitle: String(row.phone || ""), href: `/admin/customers/${row.id}`,
    }], { customer_id: row.id });
  }

  if (name === "create_draft_quote") {
    const customer = await getCustomer(db, ctx, String(a.customer_id));
    if (!customer.ok) return customer;
    const customerName = String((customer.data?.customer as { name?: string } | undefined)?.name || "");
    const { data, error } = await db.from("quotes").insert({
      sales_engineer_id: ctx.userId,
      company_id: ctx.companyId,
      status: "draft",
      subtotal: 0,
      vat_rate: 0.15,
      vat_amount: 0,
      total: 0,
      customer_id: a.customer_id,
      customer_name: customerName || null,
    }).select("id, quote_number, customer_name").maybeSingle();
    if (error) return fail(error.message);
    const row = data as Record<string, unknown> | null;
    if (!row?.id) return fail("The draft quote was not created.");
    return ok("create_draft_quote", `Draft quote ${row.quote_number || ""} created.`.trim(), [{
      kind: "quote",
      id: String(row.id),
      title: String(row.quote_number || "Draft quote"),
      subtitle: String(row.customer_name || customerName),
      status: "draft",
      href: `/admin/estimates/${row.id}`,
    }], { quote_id: row.id, items: a.items });
  }

  if (name === "archive_quote") {
    const existing = await getQuote(db, ctx, String(a.quote_id));
    if (!existing.ok) return existing;
    const rpc = await db.rpc("quote_archive", { p_quote: a.quote_id, p_reason: a.reason });
    if (rpc.error) return fail(rpc.error.message);
    return ok("archive_quote", "Quote archived.", [{
      kind: "quote", id: String(a.quote_id), title: "Quote archived", subtitle: String(a.reason), status: "archived",
    }], { quote_id: a.quote_id });
  }

  if (name === "update_job_status" || name === "schedule_job") {
    const jobOut = await getJob(db, ctx, String(a.job_id));
    if (!jobOut.ok) return jobOut;
    const job = (jobOut.data?.job || {}) as Record<string, unknown>;
    if (name === "update_job_status" && a.status === "completed" && jobNeedsUnitDocs(job)) {
      const gate = await db.rpc("unit_docs_on_file", {
        p_company: ctx.companyId,
        p_job: a.job_id,
        p_house: job.project_house_id ?? null,
        p_quote: job.quote_id ?? null,
        p_step: null,
      });
      if (!gate.error && gate.data === false) {
        return fail("This job still needs a unit document on file before it can be marked completed.");
      }
    }
    const patch = name === "update_job_status"
      ? { status: a.status }
      : { scheduled_for: `${a.scheduled_for}T08:00:00` };
    const { data, error } = await db.from("jobs").update(patch).eq("id", a.job_id).eq("company_id", ctx.companyId).select("id, title, status, scheduled_for").maybeSingle();
    if (error) return fail(error.message);
    const row = data as Record<string, unknown> | null;
    if (!row?.id) return fail("That job could not be updated.");
    return ok(name, name === "schedule_job" ? `Job scheduled for ${a.scheduled_for}.` : `Job is now ${String(a.status).replace(/_/g, " ")}.`, [{
      kind: "job",
      id: String(row.id),
      title: String(row.title || "Job"),
      subtitle: [row.status, row.scheduled_for ? String(row.scheduled_for).slice(0, 10) : null].filter(Boolean).join(" · "),
      href: `/admin/jobs/${row.id}`,
    }], { job_id: row.id });
  }

  if (name === "log_feature_request") {
    return ok("log_feature_request", "Feedback request ready to store.", [], { summary: a.summary });
  }

  return fail("That action is not available.");
}

export function assistantToolSchemas(tier: MandyTierName): unknown[] {
  const names = [
    ...["today_summary", "morning_brief", "search_customers", "get_customer", "search_quotes", "get_quote", "search_invoices", "get_invoice", "search_jobs", "get_job", "search_supplier_docs", "search_catalogue", "cash_on_hand", "housekeeping_summary", "prepare_quote_share", "prepare_invoice_share", "draft_message"],
    ...["create_customer", "create_draft_quote", "archive_quote", "update_job_status", "schedule_job", "log_feature_request"],
  ].filter((n) => assistantToolAllowed(tier, n));

  const str = (description: string) => ({ type: "string", description });
  const schemas: Record<string, { description: string; parameters: Record<string, unknown> }> = {
    today_summary: { description: "Live Today summary for this company: pending leads, overdue follow-ups, jobs today, paid quotes awaiting review, open holes.", parameters: { type: "object", properties: {}, additionalProperties: false } },
    morning_brief: { description: "Morning brief for this company. Same live figures as today_summary.", parameters: { type: "object", properties: {}, additionalProperties: false } },
    search_customers: { description: "Search this company's clients by name. For 'most recent client' / 'latest client', set latest=true and omit query.", parameters: { type: "object", properties: { query: str("Client name"), limit: { type: "number" }, latest: { type: "boolean", description: "True for the most recently updated client" } }, additionalProperties: false } },
    get_customer: { description: "Read one client in this company.", parameters: { type: "object", properties: { customer_id: str("Customer uuid") }, required: ["customer_id"], additionalProperties: false } },
    search_quotes: { description: "Search this company's quotes by quote number, client, title, project, site, house number, address, reference, notes or line items. 'house number 18', 'house 18', 'H18' and 'unit 18' all match House 18, including drafts and older quotes. When the user refines a previous search, call this again with the new detail. For 'the last quote', 'latest quote', 'latest estimate', set latest=true and omit query. Never ask for a name or number for a last/latest request.", parameters: { type: "object", properties: { query: str("Quote number, client, house, site, notes or line-item detail"), limit: { type: "number" }, latest: { type: "boolean", description: "True for the most recent quote" } }, additionalProperties: false } },
    get_quote: { description: "Read one quote in this company.", parameters: { type: "object", properties: { quote_id: str("Quote uuid") }, required: ["quote_id"], additionalProperties: false } },
    search_invoices: { description: "Search this company's invoices by invoice number, client, title, project, site, house number, address, reference, notes, internal notes or line items. You CAN search inside invoice details. 'house number 18', 'house 18', 'H18' and 'unit 18' all match House 18, including drafts and invoices older than the newest few. When the user refines a previous search, call this again with the new detail. For 'the last invoice we did', 'latest invoice', 'the last invoice we sent', set latest=true (and sent=true when they said sent) and omit query. Never ask for a name or number for a last/latest request.", parameters: { type: "object", properties: { query: str("Invoice number, client, house, site, notes or line-item detail"), limit: { type: "number" }, latest: { type: "boolean", description: "True for the most recent invoice" }, sent: { type: "boolean", description: "True when they asked for the last invoice we sent" } }, additionalProperties: false } },
    get_invoice: { description: "Read one invoice in this company.", parameters: { type: "object", properties: { invoice_id: str("Invoice uuid") }, required: ["invoice_id"], additionalProperties: false } },
    search_jobs: { description: "Search this company's jobs by title, client, site, house number, address, notes or linked quote/invoice detail. 'house number 18', 'house 18', 'H18' and 'unit 18' all match House 18. When the user refines a previous search, call this again with the new detail. For 'the last job' / 'latest job', set latest=true and omit query.", parameters: { type: "object", properties: { query: str("Job title, client, house, site, address or notes"), limit: { type: "number" }, latest: { type: "boolean", description: "True for the most recent job" } }, additionalProperties: false } },
    get_job: { description: "Read one job in this company.", parameters: { type: "object", properties: { job_id: str("Job uuid") }, required: ["job_id"], additionalProperties: false } },
    search_supplier_docs: { description: "Search this company's supplier documents.", parameters: { type: "object", properties: { query: str("Supplier, doc number or file name"), limit: { type: "number" } }, required: ["query"], additionalProperties: false } },
    search_catalogue: { description: "Search the live catalogue.", parameters: { type: "object", properties: { query: str("Product name or code"), limit: { type: "number" } }, required: ["query"], additionalProperties: false } },
    cash_on_hand: { description: "Latest cash-on-hand bank balances for this company.", parameters: { type: "object", properties: {}, additionalProperties: false } },
    housekeeping_summary: { description: "No Open Holes housekeeping summary for this company.", parameters: { type: "object", properties: {}, additionalProperties: false } },
    prepare_quote_share: { description: "Drop a shareable quote card in chat. Does not email or WhatsApp. The human taps the card buttons.", parameters: { type: "object", properties: { quote_id: str("Quote uuid") }, required: ["quote_id"], additionalProperties: false } },
    prepare_invoice_share: { description: "Drop a shareable invoice card in chat. Does not email or WhatsApp. The human taps the card buttons.", parameters: { type: "object", properties: { invoice_id: str("Invoice uuid") }, required: ["invoice_id"], additionalProperties: false } },
    draft_message: { description: "Drop an editable draft email/WhatsApp card. Never sends. The human taps Send on the card.", parameters: { type: "object", properties: { body: str("Message body"), subject: str("Subject"), recipient: str("Recipient name"), email: str("Email"), phone: str("Phone"), customer_id: str("Customer uuid"), channel: { type: "string", enum: ["email", "whatsapp", "both"] } }, required: ["body"], additionalProperties: false } },
    create_customer: { description: "Prepare creating a client. Does not write until the user taps Confirm.", parameters: { type: "object", properties: { name: str("Client name"), phone: str("Phone"), email: str("Email optional"), city: str("City optional"), notes: str("Notes optional") }, required: ["name", "phone"], additionalProperties: false } },
    create_draft_quote: { description: "Prepare a draft quote for a client. Does not write until Confirm.", parameters: { type: "object", properties: { customer_id: str("Customer uuid"), items: { type: "array", items: { type: "object" } } }, required: ["customer_id"], additionalProperties: false } },
    archive_quote: { description: "Prepare archiving a quote with a reason. Does not write until Confirm.", parameters: { type: "object", properties: { quote_id: str("Quote uuid"), reason: str("Archive reason") }, required: ["quote_id", "reason"], additionalProperties: false } },
    update_job_status: { description: "Prepare a job status change. Completing an install still needs unit documents. Does not write until Confirm.", parameters: { type: "object", properties: { job_id: str("Job uuid"), status: { type: "string", enum: ["scheduled", "dispatched", "in_progress", "completed", "cancelled"] } }, required: ["job_id", "status"], additionalProperties: false } },
    schedule_job: { description: "Prepare scheduling a job on a date. Does not write until Confirm.", parameters: { type: "object", properties: { job_id: str("Job uuid"), scheduled_for: str("YYYY-MM-DD") }, required: ["job_id", "scheduled_for"], additionalProperties: false } },
    log_feature_request: { description: "Prepare logging a software or support request for the platform owner. Never changes code.", parameters: { type: "object", properties: { summary: str("What the user asked for") }, required: ["summary"], additionalProperties: false } },
  };

  return names.map((name) => ({
    type: "function",
    function: { name, description: schemas[name].description, parameters: schemas[name].parameters },
  }));
}
