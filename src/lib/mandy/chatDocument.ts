/**
 * Quote and invoice cards for Mandy's chat. Opening a document stays in the
 * overlay: the card carries the summary, PDF, share, and Open full page.
 * Writes preview on a Confirm card and only run after that tap.
 */
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fmtRand, type MandyResult } from "@/lib/mandy/actions";
import type { MandyCard, MandyShare } from "@/lib/mandy/assistantUi";
import { matchQuoteItem, qtyPatch, linePriceDecision, type EditItem, type EditArea } from "@/lib/mandy/quoteEdits";
import { getActiveQuoteMarkupRates } from "@/lib/pricing";
import { matchCatalog } from "@/lib/mandy/catalogMatch";
import { catalogLineFields } from "@/lib/mandy/quoteOps";
import { getAssistantContext, setAssistantContext } from "@/stores/assistantContextStore";
import { publicQuoteUrl } from "@/lib/publicAppUrl";
import { liveProducts } from "@/lib/liveProducts";
import { voidInvoiceBlockReason } from "@/lib/voidInvoice";
import type { PaletteProduct } from "@/components/catalog/QuoteBuilderTab";

const QUOTE_COLS = "id, quote_number, customer_name, customer_id, status, total, notes, client_summary, followup_next_at, created_at, public_token, archived_at, vat_rate, subtotal, discount_type, discount_value";
const INVOICE_COLS = "id, invoice_number, customer_name, customer_id, customer_email, customer_phone, status, grand_total, due_date, notes, created_at, issue_date, pdf_url, line_items, archived_at";

type QuoteRow = {
  id: string;
  quote_number?: string | null;
  customer_name?: string | null;
  customer_id?: string | null;
  status?: string | null;
  total?: number | null;
  notes?: string | null;
  client_summary?: string | null;
  followup_next_at?: string | null;
  created_at?: string | null;
  public_token?: string | null;
};

type InvoiceRow = {
  id: string;
  invoice_number?: string | null;
  customer_name?: string | null;
  customer_id?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  status?: string | null;
  grand_total?: number | null;
  due_date?: string | null;
  notes?: string | null;
  created_at?: string | null;
  issue_date?: string | null;
  pdf_url?: string | null;
  line_items?: unknown;
};

const day = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(+d)) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
};

async function customerContact(customerId?: string | null): Promise<{ email: string | null; phone: string | null; name: string | null }> {
  if (!customerId) return { email: null, phone: null, name: null };
  const { data } = await supabase.from("customers").select("id, name, email, phone").eq("id", customerId).maybeSingle();
  return {
    email: data?.email ? String(data.email) : null,
    phone: data?.phone ? String(data.phone) : null,
    name: data?.name ? String(data.name) : null,
  };
}

async function shareSettings(): Promise<Pick<MandyShare, "emailReady" | "whatsappReady" | "emailSetupHint" | "whatsappSetupHint">> {
  const { data } = await supabase.from("company_profiles").select("email, whatsapp").eq("is_default", true).maybeSingle();
  const emailReady = Boolean(data?.email);
  const whatsappReady = Boolean(data?.whatsapp);
  return {
    emailReady,
    whatsappReady,
    emailSetupHint: emailReady ? null : "Email settings need setup. Email opens your mail app until company mail is ready.",
    whatsappSetupHint: whatsappReady ? null : "WhatsApp settings need setup. WhatsApp opens on this phone until the company number is saved.",
  };
}

function lineSummary(rows: Array<{ item_name?: string | null; quantity?: number | null; total_price?: number | null; parent_item_id?: string | null }>): string[] {
  return rows
    .filter((row) => !row.parent_item_id)
    .slice(0, 8)
    .map((row) => {
      const qty = Number(row.quantity) || 1;
      const amount = row.total_price != null ? ` · ${fmtRand(Number(row.total_price))}` : "";
      return `${qty} × ${row.item_name || "Line"}${amount}`;
    });
}

export async function loadQuoteCard(quoteId: string): Promise<MandyCard | null> {
  const { data } = await supabase.from("quotes").select(QUOTE_COLS).eq("id", quoteId).maybeSingle();
  if (!data) return null;
  const row = data as QuoteRow;
  const [{ data: items }, contact, settings] = await Promise.all([
    supabase.from("quote_items").select("item_name, quantity, total_price, parent_item_id, sort_order").eq("quote_id", quoteId).order("sort_order"),
    customerContact(row.customer_id),
    shareSettings(),
  ]);
  const name = String(row.customer_name || contact.name || "Client");
  const number = String(row.quote_number || "Quote");
  const lines = lineSummary((items || []) as Array<{ item_name?: string | null; quantity?: number | null; total_price?: number | null; parent_item_id?: string | null }>);
  const token = row.public_token ? String(row.public_token) : null;
  return {
    kind: "quote",
    id: row.id,
    title: number,
    subtitle: name,
    amount: fmtRand(Number(row.total) || 0),
    status: String(row.status || ""),
    date: day(row.created_at),
    meta: [row.client_summary, row.notes].filter(Boolean).join(" · ").slice(0, 180) || undefined,
    href: `/admin/estimates/${row.id}`,
    lines,
    share: {
      kind: "quote",
      quoteId: row.id,
      customerId: row.customer_id || null,
      publicToken: token,
      clientPath: token ? `/quote/${token}` : null,
      previewHref: `/admin/estimates/${row.id}`,
      email: contact.email,
      phone: contact.phone,
      recipient: name,
      subject: `Your quote ${number}`,
      body: `Hi ${name}, your quote ${number} for ${fmtRand(Number(row.total) || 0)} is ready.`,
      ...settings,
    },
  };
}

export async function loadInvoiceCard(invoiceId: string): Promise<MandyCard | null> {
  const { data } = await supabase.from("invoices").select(INVOICE_COLS).eq("id", invoiceId).maybeSingle();
  if (!data) return null;
  const row = data as InvoiceRow;
  const contact = await customerContact(row.customer_id);
  const settings = await shareSettings();
  const name = String(row.customer_name || contact.name || "Client");
  const number = String(row.invoice_number || "Invoice");
  const rawLines = Array.isArray(row.line_items) ? row.line_items as Array<{ description?: string; item_name?: string; quantity?: number; amount?: number }> : [];
  const lines = rawLines.slice(0, 8).map((line) => {
    const qty = Number(line.quantity) || 1;
    const label = line.description || line.item_name || "Line";
    const amount = line.amount != null ? ` · ${fmtRand(Number(line.amount))}` : "";
    return `${qty} × ${label}${amount}`;
  });
  return {
    kind: "invoice",
    id: row.id,
    title: number,
    subtitle: name,
    amount: fmtRand(Number(row.grand_total) || 0),
    status: String(row.status || ""),
    date: day(row.issue_date || row.created_at),
    meta: [row.due_date ? `Due ${day(row.due_date)}` : null, row.notes].filter(Boolean).join(" · ") || undefined,
    href: `/admin/invoices/${row.id}`,
    lines,
    share: {
      kind: "invoice",
      invoiceId: row.id,
      customerId: row.customer_id || null,
      previewHref: `/admin/invoices/${row.id}`,
      clientPath: `/admin/invoices/${row.id}`,
      email: row.customer_email || contact.email,
      phone: row.customer_phone || contact.phone,
      recipient: name,
      subject: `Invoice ${number}`,
      body: `Hi ${name}, invoice ${number} for ${fmtRand(Number(row.grand_total) || 0)} is ready.${row.pdf_url ? ` PDF: ${row.pdf_url}` : ""}`,
      pdfUrl: row.pdf_url || null,
      ...settings,
    },
  };
}

export function rememberOpenQuote(card: MandyCard) {
  if (card.kind !== "quote" || !card.id) return;
  setAssistantContext({
    open_quote_id: card.id,
    open_quote_number: card.title,
    open_quote_status: card.status || undefined,
    selected_customer_name: card.subtitle,
  });
}

export function rememberOpenInvoice(card: MandyCard) {
  if (card.kind !== "invoice" || !card.id) return;
  setAssistantContext({
    open_invoice_id: card.id,
    selected_customer_name: card.subtitle,
  });
}

export async function openQuoteInChat(quote: { id: string; quote_number?: string | null; customer_name?: string | null }): Promise<MandyResult> {
  const card = await loadQuoteCard(quote.id);
  if (!card) return { ok: false, message: "That quote is no longer available." };
  rememberOpenQuote(card);
  return {
    ok: true,
    message: `Here is ${card.title}${card.subtitle ? ` for ${card.subtitle}` : ""}.`,
    cards: [card],
    data: { quote_id: quote.id, stay_in_chat: true },
  };
}

export async function openInvoiceInChat(invoice: { id: string }): Promise<MandyResult> {
  const card = await loadInvoiceCard(invoice.id);
  if (!card) return { ok: false, message: "That invoice is no longer available." };
  rememberOpenInvoice(card);
  return {
    ok: true,
    message: `Here is ${card.title}${card.subtitle ? ` for ${card.subtitle}` : ""}.`,
    cards: [card],
    data: { invoice_id: invoice.id, stay_in_chat: true },
  };
}

export function isQuoteOrInvoiceRoute(route: string): boolean {
  return /^\/admin\/(estimates|invoices)\/[^/?#]+/.test(route);
}

export function recordIdFromRoute(route: string): { kind: "quote" | "invoice"; id: string } | null {
  const quote = route.match(/^\/admin\/estimates\/([^/?#]+)/);
  if (quote) return { kind: "quote", id: quote[1] };
  const invoice = route.match(/^\/admin\/invoices\/([^/?#]+)/);
  if (invoice) return { kind: "invoice", id: invoice[1] };
  return null;
}

async function currentQuoteId(explicit?: unknown): Promise<string | null> {
  if (typeof explicit === "string" && explicit) return explicit;
  return getAssistantContext().open_quote_id || null;
}

async function loadQuoteForEdit(quoteId: string) {
  const { data: quote, error } = await supabase.from("quotes").select("id, quote_number, status, notes, client_summary, followup_next_at").eq("id", quoteId).maybeSingle();
  if (error || !quote) return null;
  const [{ data: items }, { data: areas }] = await Promise.all([
    supabase.from("quote_items").select("*").eq("quote_id", quoteId).order("sort_order"),
    supabase.from("quote_areas").select("id, name").eq("quote_id", quoteId),
  ]);
  return { quote, items: (items || []) as EditItem[], areas: (areas || []) as EditArea[] };
}

function draftOnly(status?: string | null): string | null {
  const s = String(status || "").toLowerCase();
  if (s && s !== "draft") return `This quote is ${s}, so it's read-only.`;
  return null;
}

function confirmWrite(summary: string, run: () => Promise<MandyResult>, lines?: string[]): MandyResult {
  return { ok: true, message: `Awaiting on-screen confirmation. ${summary}`, confirm: { summary, lines, run } };
}

async function refreshQuoteCard(quoteId: string, message: string): Promise<MandyResult> {
  const card = await loadQuoteCard(quoteId);
  if (card) rememberOpenQuote(card);
  return { ok: true, message, cards: card ? [card] : [], data: { quote_id: quoteId, stay_in_chat: true } };
}

async function refreshInvoiceCard(invoiceId: string, message: string): Promise<MandyResult> {
  const card = await loadInvoiceCard(invoiceId);
  if (card) rememberOpenInvoice(card);
  return { ok: true, message, cards: card ? [card] : [], data: { invoice_id: invoiceId, stay_in_chat: true } };
}

export async function chatSetQty(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first, then say the line and quantity." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const qty = Number(args.qty);
  if (!(qty > 0)) return { ok: false, message: "Give a quantity above zero." };
  const match = matchQuoteItem(loaded.items, loaded.areas, String(args.item || ""));
  if (!match.hits.length) return { ok: false, message: `I couldn't find “${args.item || "that line"}” on ${loaded.quote.quote_number || "this quote"}.` };
  if (match.hits.length > 1) {
    return {
      ok: true,
      message: "Several lines match. Waiting for the user to tap one.",
      choices: match.hits.map((hit) => ({ label: hit.item_name, action: "set_qty", args: { item: hit.item_name, qty, quote_id: quoteId } })),
    };
  }
  const item = match.hits[0];
  const patch = qtyPatch(item, qty);
  return confirmWrite(
    `Change ${item.item_name} to ${patch.value}?`,
    async () => {
      const { error } = await supabase.from("quote_items").update(patch.patch as never).eq("id", item.id);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, `Changed ${item.item_name} to ${patch.value}.`);
    },
    [`${item.item_name}: ${item.quantity ?? item.length ?? "—"} → ${patch.value}`],
  );
}

export async function chatSetLinePrice(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first, then say the line and price." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const match = matchQuoteItem(loaded.items, loaded.areas, String(args.item || ""));
  if (!match.hits.length) return { ok: false, message: `I couldn't find “${args.item || "that line"}” on ${loaded.quote.quote_number || "this quote"}.` };
  if (match.hits.length > 1) {
    return {
      ok: true,
      message: "Several lines match. Waiting for the user to tap one.",
      choices: match.hits.map((hit) => ({ label: hit.item_name, action: "set_line_price", args: { item: hit.item_name, price: args.price, quote_id: quoteId } })),
    };
  }
  const item = match.hits[0];
  const rates = getActiveQuoteMarkupRates() || { units: 0, materials: 0 };
  const decision = linePriceDecision(item, Number(args.price), rates);
  if (decision.kind === "refuse") return { ok: false, message: decision.reason };
  return confirmWrite(
    `Set ${item.item_name} to ${fmtRand(Number(args.price))} excl. VAT?`,
    async () => {
      const { error } = await supabase.from("quote_items").update(decision.patch as never).eq("id", item.id);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, `Set ${item.item_name} to ${fmtRand(Number(args.price))} excl. VAT.`);
    },
    [`${item.item_name}: ${fmtRand(Number(item.unit_price) || 0)} → ${fmtRand(Number(args.price))}`],
  );
}

export async function chatAddNote(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first, then say the note." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const text = String(args.text || "").trim();
  if (!text) return { ok: false, message: "What should the note say?" };
  const next = [loaded.quote.notes, text].filter(Boolean).join("\n");
  return confirmWrite(
    `Add this note to ${loaded.quote.quote_number || "the quote"}?`,
    async () => {
      const { error } = await supabase.from("quotes").update({ notes: next }).eq("id", quoteId);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, "Added the note.");
    },
    [text],
  );
}

export async function chatEditNote(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const text = String(args.text || "").trim();
  if (!text) return { ok: false, message: "What should the note say?" };
  return confirmWrite(
    `Change the quote note to “${text}”?`,
    async () => {
      const { error } = await supabase.from("quotes").update({ notes: text }).eq("id", quoteId);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, "Changed the note.");
    },
    [String(loaded.quote.notes || "No note yet"), `→ ${text}`],
  );
}

export async function chatSetQuoteFollowup(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const when = String(args.date || args.followup_next_at || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(when)) return { ok: false, message: "Give the follow-up date as a day I can save." };
  const dayValue = when.slice(0, 10);
  return confirmWrite(
    `Set the follow-up on ${loaded.quote.quote_number || "this quote"} to ${dayValue}?`,
    async () => {
      const { error } = await supabase.from("quotes").update({ followup_next_at: `${dayValue}T08:00:00` }).eq("id", quoteId);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, `Follow-up is ${dayValue}.`);
    },
  );
}

export async function chatSetQuoteSummary(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const text = String(args.text || args.client_summary || "").trim();
  if (!text) return { ok: false, message: "What should the client-facing description say?" };
  return confirmWrite(
    `Change the client description on ${loaded.quote.quote_number || "this quote"}?`,
    async () => {
      const { error } = await supabase.from("quotes").update({ client_summary: text }).eq("id", quoteId);
      if (error) return { ok: false, message: error.message };
      return refreshQuoteCard(quoteId, "Updated the client description.");
    },
    [text],
  );
}

export async function chatAddItem(args: Record<string, unknown>): Promise<MandyResult> {
  const quoteId = await currentQuoteId(args.quote_id);
  if (!quoteId) return { ok: false, message: "Open the quote in chat first, then name the product." };
  const loaded = await loadQuoteForEdit(quoteId);
  if (!loaded) return { ok: false, message: "That quote is no longer available." };
  const blocked = draftOnly(loaded.quote.status);
  if (blocked) return { ok: false, message: blocked };
  const query = String(args.query || "").trim();
  if (!query) return { ok: false, message: "Which product should I add?" };
  const { data: products, error } = await liveProducts()
    .select("id, product_code, short_name, name, spoken_name, search_aliases, search_tags, brand, description, btu_rating, archived, pdf_upload_id, sold_in_length, unit_length, supplier_name, category, cost_price, sell_price, markup_percent")
    .limit(400);
  if (error) return { ok: false, message: error.message };
  const matched = matchCatalog(query, (products || []) as PaletteProduct[], []);
  if (!matched.pick) {
    if (matched.options.length) {
      return {
        ok: true,
        message: "Several products match. Waiting for the user to tap one.",
        choices: matched.options.slice(0, 3).map((opt) => ({
          label: opt.kind === "product" ? (opt.product.short_name || opt.product.product_code || query) : opt.kit.name,
          action: "add_item_to_area",
          args: { query: opt.kind === "product" ? (opt.product.short_name || opt.product.product_code || query) : opt.kit.name, quantity: args.quantity, quote_id: quoteId, area: args.area },
        })),
      };
    }
    return { ok: false, message: `I couldn't find “${query}” in the catalogue.` };
  }
  if (matched.pick.kind !== "product") return { ok: false, message: "Open the full quote page to add that kit." };
  const product = matched.pick.product as PaletteProduct;
  const qty = Number(args.quantity) > 0 ? Number(args.quantity) : (matched.qty || 1);
  const areaName = String(args.area || "").trim();
  const area = areaName
    ? loaded.areas.find((a) => a.name.toLowerCase() === areaName.toLowerCase()) || loaded.areas.find((a) => a.name.toLowerCase().includes(areaName.toLowerCase()))
    : (loaded.areas.length === 1 ? loaded.areas[0] : null);
  if (!area && loaded.areas.length > 1) {
    return {
      ok: true,
      message: "Which area should this go in?",
      choices: loaded.areas.map((a) => ({ label: a.name, action: "add_item_to_area", args: { query, quantity: qty, area: a.name, quote_id: quoteId } })),
    };
  }
  const fields = catalogLineFields(product, qty);
  const { unitSell: _u, ...row } = fields;
  return confirmWrite(
    `Add ${qty} × ${row.item_name} to ${area?.name || "the quote"}?`,
    async () => {
      const { error: insertError } = await supabase.from("quote_items").insert({
        ...row,
        quote_id: quoteId,
        area_id: area?.id || null,
        sort_order: loaded.items.length,
        source: "catalog",
      });
      if (insertError) return { ok: false, message: insertError.message };
      return refreshQuoteCard(quoteId, `Added ${qty} × ${row.item_name}.`);
    },
    [`${qty} × ${row.item_name} · ${fmtRand(Number(row.unit_price) * qty)} excl. VAT`],
  );
}

export async function chatVoidInvoice(args: Record<string, unknown>): Promise<MandyResult> {
  const invoiceId = (typeof args.invoice_id === "string" && args.invoice_id) || getAssistantContext().open_invoice_id;
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!invoiceId) return { ok: false, message: "Open the invoice in chat first, or say the invoice number." };
  if (!reason) return { ok: false, message: "Say why this invoice should be voided." };
  const { data } = await supabase.from("invoices").select("id, invoice_number, status, company_id").eq("id", invoiceId).maybeSingle();
  if (!data) return { ok: false, message: "That invoice is no longer available." };
  const { data: payments } = await supabase.from("payments").select("amount").eq("invoice_id", invoiceId);
  const paid = ((payments || []) as Array<{ amount?: number | string | null }>).some((p) => Number(p.amount) > 0);
  const blocked = voidInvoiceBlockReason({ status: data.status, amountPaid: paid ? 1 : 0, paymentCount: paid ? 1 : 0 });
  if (blocked) return { ok: false, message: blocked };
  return confirmWrite(
    `Void invoice ${data.invoice_number || ""}?`.trim(),
    async () => {
      const { error } = await (supabase.rpc as any)("void_invoice", { p_invoice_id: invoiceId, p_reason: reason });
      if (error) return { ok: false, message: error.message };
      return refreshInvoiceCard(invoiceId, `Voided invoice ${data.invoice_number || ""}. The number stays.`);
    },
    [`Reason: ${reason}`, "The invoice number stays. Receivables and reminders drop it."],
  );
}

export async function chatUpdateInvoice(args: Record<string, unknown>): Promise<MandyResult> {
  const invoiceId = (typeof args.invoice_id === "string" && args.invoice_id) || getAssistantContext().open_invoice_id;
  if (!invoiceId) return { ok: false, message: "Open the invoice in chat first." };
  const { data } = await supabase.from("invoices").select("id, invoice_number, status, notes, due_date").eq("id", invoiceId).maybeSingle();
  if (!data) return { ok: false, message: "That invoice is no longer available." };
  const patch: Record<string, unknown> = {};
  const lines: string[] = [];
  if (typeof args.notes === "string" && args.notes.trim()) {
    patch.notes = args.notes.trim();
    lines.push(`Notes: ${args.notes.trim()}`);
  }
  if (typeof args.due_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(args.due_date)) {
    patch.due_date = args.due_date.slice(0, 10);
    patch.due_date_manual = true;
    lines.push(`Due date: ${patch.due_date}`);
  }
  if (!Object.keys(patch).length) return { ok: false, message: "Say the invoice note or due date to change." };
  return confirmWrite(
    `Update invoice ${data.invoice_number || ""}?`.trim(),
    async () => {
      const { error } = await supabase.from("invoices").update(patch as never).eq("id", invoiceId);
      if (error) return { ok: false, message: error.message };
      return refreshInvoiceCard(invoiceId, `Updated invoice ${data.invoice_number || ""}.`.trim());
    },
    lines,
  );
}

let pdfRoot: Root | null = null;
let pdfHost: HTMLDivElement | null = null;

async function mountQuotePdf(quoteId: string) {
  const { default: ClientQuotePdfRoot } = await import("@/components/quoting/ClientQuotePdfRoot");
  if (!pdfHost) {
    pdfHost = document.createElement("div");
    pdfHost.setAttribute("data-mandy-pdf-host", "true");
    document.body.appendChild(pdfHost);
  }
  if (!pdfRoot) pdfRoot = createRoot(pdfHost);
  pdfRoot.render(createElement(ClientQuotePdfRoot, { quoteId }));
}

export async function shareQuoteOrInvoicePdf(card: MandyCard): Promise<{ ok: boolean; message: string }> {
  try {
    if (card.kind === "quote" && card.id) {
      await mountQuotePdf(card.id);
      const { renderClientQuotePdfBlob } = await import("@/lib/renderClientQuotePdf");
      const { blob, quoteNumber } = await renderClientQuotePdfBlob({ quoteId: card.id });
      const file = new File([blob], `${quoteNumber || card.title}.pdf`, { type: "application/pdf" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: card.title, text: card.subtitle || card.title });
        return { ok: true, message: "PDF ready to share." };
      }
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      return { ok: true, message: "Opened the quote PDF." };
    }
    if (card.kind === "invoice") {
      const pdfUrl = card.share?.pdfUrl;
      if (pdfUrl) {
        const res = await fetch(pdfUrl);
        if (res.ok) {
          const blob = await res.blob();
          const file = new File([blob], `${card.title}.pdf`, { type: "application/pdf" });
          if (navigator.share && navigator.canShare?.({ files: [file] })) {
            await navigator.share({ files: [file], title: card.title });
            return { ok: true, message: "PDF ready to share." };
          }
        }
        window.open(pdfUrl, "_blank", "noopener,noreferrer");
        return { ok: true, message: "Opened the invoice PDF." };
      }
      if (card.href) {
        window.open(card.href, "_blank", "noopener,noreferrer");
        return { ok: true, message: "Opened the invoice so you can download the PDF." };
      }
    }
    if (card.share?.publicToken) {
      window.open(publicQuoteUrl(card.share.publicToken), "_blank", "noopener,noreferrer");
      return { ok: true, message: "Opened the client quote." };
    }
    return { ok: false, message: "I couldn't make that PDF just now." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "I couldn't make that PDF just now." };
  }
}
