import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  documentMatches,
  extractHouseNo,
  invoiceHaystack,
  invoicePickerLabel,
  quoteHaystack,
  quotePickerLabel,
  searchNeedles,
} from "@/lib/mandy/documentSearch";
import { searchCompanyInvoices, searchCompanyQuotes } from "@/lib/mandy/documentLookup";
import { invoicePickerLabel as sharedInvoicePickerLabel } from "../../supabase/functions/_shared/mandyDocumentSearch";
import { searchCompanyInvoices as searchSharedInvoices } from "../../supabase/functions/_shared/mandyDocumentLookup";
import { runReadTool, type AssistantCtx, type UserDb } from "../../supabase/functions/_shared/mandyAssistant";
import { DOCUMENT_SEARCH_RULE, realtimeInstructions } from "../../supabase/functions/_shared/mandyRealtime";
import { ASSISTANT_SYSTEM_RULES } from "../../supabase/functions/_shared/mandyGuard";
import { MANDY_ACTION_SCHEMAS } from "@/lib/mandy/actions";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HOUSE_18 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INV_HOUSE_18 = "11111111-1111-4111-8111-111111111111";
const INV_NEW_1 = "22222222-2222-4222-8222-222222222221";
const INV_NEW_2 = "22222222-2222-4222-8222-222222222222";
const INV_NEW_3 = "22222222-2222-4222-8222-222222222223";
const INV_NEW_4 = "22222222-2222-4222-8222-222222222224";
const INV_NEW_5 = "22222222-2222-4222-8222-222222222225";
const INV_NEW_6 = "22222222-2222-4222-8222-222222222226";
const QUOTE_18 = "33333333-3333-4333-8333-333333333333";

const ctx: AssistantCtx = {
  userId: "77777777-7777-4777-8777-777777777777",
  companyId: COMPANY,
  companyName: "Massair CT",
  tier: "admin",
  isPlatformOwner: false,
};

const cape = "CAPE ESTATES PAARL (Pty) Ltd";

function newerCape(id: string, number: string, house: string, created: string) {
  return {
    id,
    company_id: COMPANY,
    invoice_number: number,
    customer_name: cape,
    status: "sent",
    grand_total: 12000,
    archived_at: null,
    created_at: created,
    notes: `House ${house}`,
    line_items: [{ description: `HOUSE ${house} - CAPE ESTATES PAARL` }],
    project_house_id: null,
    project_house: { house_no: house, project: { name: "Paarl Estate" } },
  };
}

const storeRows = {
  invoices: [
    {
      id: INV_HOUSE_18,
      company_id: COMPANY,
      invoice_number: "0010016",
      customer_name: cape,
      status: "draft",
      grand_total: 18800,
      archived_at: null,
      created_at: "2026-11-02T08:00:00Z",
      notes: "Draft for House 18",
      line_items: [{ description: "HOUSE 18 - CAPE ESTATES PAARL" }],
      project_house_id: HOUSE_18,
      project_house: { id: HOUSE_18, house_no: "18", project: { name: "Paarl Estate" } },
    },
    newerCape(INV_NEW_1, "0010033", "33", "2026-12-20T08:00:00Z"),
    newerCape(INV_NEW_2, "0010031", "31", "2026-12-19T08:00:00Z"),
    newerCape(INV_NEW_3, "0010030", "30", "2026-12-18T08:00:00Z"),
    newerCape(INV_NEW_4, "0010029", "29", "2026-12-17T08:00:00Z"),
    newerCape(INV_NEW_5, "0010023", "23", "2026-12-16T08:00:00Z"),
    newerCape(INV_NEW_6, "0010021", "21", "2026-12-15T08:00:00Z"),
  ],
  quotes: [
    {
      id: QUOTE_18,
      company_id: COMPANY,
      quote_number: "Q-2026-0018",
      customer_name: cape,
      status: "draft",
      total: 18800,
      archived_at: null,
      created_at: "2026-11-01T08:00:00Z",
      notes: "Quote for house number 18",
      reference_text: "H18",
      project_house_id: HOUSE_18,
      project_house: { house_no: "18", project: { name: "Paarl Estate" } },
    },
  ],
  quote_items: [
    { quote_id: QUOTE_18, item_name: "House 18 install", description: "Supply and fit", notes: null },
  ],
  invoice_items: [
    { invoice_id: INV_HOUSE_18, description: "HOUSE 18 - CAPE ESTATES PAARL", line_name: "House 18", room_label: null },
  ],
  project_houses: [
    { id: HOUSE_18, company_id: COMPANY, house_no: "18", project_id: "p1" },
  ],
  invoice_house_coverage: [],
  quote_areas: [],
  jobs: [],
  customers: [],
  company_profiles: [{ company_id: COMPANY, is_default: true, email: "office@example.com", whatsapp: "27820000000" }],
};

function memoryDb(rows: Record<string, Record<string, unknown>[]>): UserDb {
  return {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let sortCol: string | null = null;
      let sortAsc = true;
      let take = Infinity;
      const api: any = {
        select() { return api; },
        eq(col: string, val: unknown) { filters.push((row) => row[col] === val); return api; },
        neq(col: string, val: unknown) { filters.push((row) => row[col] !== val); return api; },
        is(col: string, val: unknown) { filters.push((row) => row[col] === val); return api; },
        in(col: string, vals: unknown[]) { filters.push((row) => vals.includes(row[col])); return api; },
        ilike(col: string, pattern: string) {
          const needle = String(pattern).replace(/%/g, "").toLowerCase();
          filters.push((row) => String(row[col] ?? "").toLowerCase().includes(needle));
          return api;
        },
        or(expr: string) {
          const parts = String(expr).split(",").map((part) => {
            const m = part.match(/^([^.]+)\.ilike\.(.*)$/);
            return m ? { col: m[1], needle: m[2].replace(/%/g, "").toLowerCase() } : null;
          }).filter(Boolean) as Array<{ col: string; needle: string }>;
          filters.push((row) => parts.some((p) => String(row[p.col] ?? "").toLowerCase().includes(p.needle)));
          return api;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          sortCol = col;
          sortAsc = opts?.ascending !== false;
          return api;
        },
        limit(n: number) { take = n; return api; },
        maybeSingle: async () => ({ data: sorted()[0] ?? null, error: null }),
        then(resolve: (v: unknown) => unknown) {
          return Promise.resolve({ data: sorted(), error: null }).then(resolve);
        },
      };
      const sorted = () => {
        let list = (rows[table] || []).filter((row) => filters.every((f) => f(row)));
        if (sortCol) {
          const col = sortCol;
          list = [...list].sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        return list.slice(0, take);
      };
      return api;
    },
    rpc: async () => ({ data: [], error: null }),
  };
}

describe("Mandy document detail search", () => {
  it("normalises house number 18, house 18, H18 and unit 18 to House 18", () => {
    expect(extractHouseNo("Look for one that says house number 18.")).toBe("18");
    expect(extractHouseNo("house 18")).toBe("18");
    expect(extractHouseNo("H18")).toBe("18");
    expect(extractHouseNo("unit 18")).toBe("18");
  });

  it("matches House 18 in title, site, notes and line items, including drafts", () => {
    const draft = storeRows.invoices[0];
    expect(documentMatches(invoiceHaystack(draft), "house number 18")).toBe(true);
    expect(documentMatches(invoiceHaystack({ ...draft, notes: "See House 18 on site", line_items: [] }), "H18")).toBe(true);
    expect(documentMatches(invoiceHaystack({ ...draft, notes: "", line_items: [{ description: "Install at unit 18" }] }), "unit 18")).toBe(true);
    expect(documentMatches(invoiceHaystack(storeRows.invoices[1]), "house number 18")).toBe(false);
    expect(documentMatches(quoteHaystack(storeRows.quotes[0]), "house number 18")).toBe(true);
  });

  it("puts house and status on picker buttons instead of repeating the client name", () => {
    expect(invoicePickerLabel(storeRows.invoices[0])).toBe("0010016 · CAPE ESTATES PAARL · House 18 (Draft)");
    expect(invoicePickerLabel(storeRows.invoices[1])).toBe("0010033 · CAPE ESTATES PAARL · House 33 (Sent)");
    expect(quotePickerLabel(storeRows.quotes[0])).toBe("Q-2026-0018 · CAPE ESTATES PAARL · House 18 (Draft)");
    expect(sharedInvoicePickerLabel(storeRows.invoices[0])).toBe(invoicePickerLabel(storeRows.invoices[0]));
  });

  it("does not search the whole spoken sentence as a line-item pattern", () => {
    expect(searchNeedles("Can you open the invoice for house 18 please, if we have one?").join(" ")).not.toMatch(/please/);
  });

  it("finds the older draft House 18 invoice even when six newer Cape Estates invoices exist", async () => {
    const db = memoryDb(storeRows);
    const hits = await searchCompanyInvoices(db, "Look for one that says house number 18.", 8);
    expect(hits.map((h) => h.invoice_number)).toEqual(["0010016"]);
    expect(invoicePickerLabel(hits[0])).toContain("House 18");
    const shared = await searchSharedInvoices(db, "house 18", 8, COMPANY);
    expect(shared[0]?.id).toBe(INV_HOUSE_18);
  });

  it("finds a draft quote by house number through notes and line items", async () => {
    const hits = await searchCompanyQuotes(memoryDb(storeRows), "unit 18", 8);
    expect(hits[0]?.id).toBe(QUOTE_18);
    expect(quotePickerLabel(hits[0])).toContain("House 18");
  });

  it("lets the assistant search_invoices tool return the House 18 draft card", async () => {
    const out = await runReadTool(memoryDb(storeRows), ctx, "search_invoices", { query: "house number 18", limit: 8 });
    expect(out.ok).toBe(true);
    expect(out.cards).toHaveLength(1);
    expect(out.cards[0]?.id).toBe(INV_HOUSE_18);
    expect(out.cards[0]?.title).toBe("0010016");
    expect(out.cards[0]?.subtitle).toMatch(/House 18/);
    expect(out.cards[0]?.status).toBe("draft");
  });

  it("tells realtime and agent Mandy they can search inside invoice details", () => {
    expect(DOCUMENT_SEARCH_RULE).toMatch(/CAN search inside invoice, quote and job details/);
    expect(DOCUMENT_SEARCH_RULE).toMatch(/house number 18/);
    expect(ASSISTANT_SYSTEM_RULES).toMatch(/CAN search inside invoice, quote and job details/);
    expect(MANDY_ACTION_SCHEMAS.open_invoice.description).toMatch(/CAN search inside invoice details/);
    expect(MANDY_ACTION_SCHEMAS.open_quote.description).toMatch(/CAN search inside quote details/);
    const prepared = realtimeInstructions({
      botName: "Mandy",
      companyName: "Massair",
      parent: false,
      tier: "admin",
      context: {},
    });
    expect(prepared).toMatch(/call the same tool again with the new detail query/);
    const agent = readFileSync("supabase/functions/mandy-agent/index.ts", "utf8");
    expect(agent).toMatch(/DOCUMENT_SEARCH_RULE/);
  });
});
