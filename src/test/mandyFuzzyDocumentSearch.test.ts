import { describe, expect, it } from "vitest";
import { documentMatches, quoteHaystack } from "@/lib/mandy/documentSearch";
import { searchCompanyInvoices, searchCompanyJobs, searchCompanyQuotes } from "@/lib/mandy/documentLookup";
import { searchCompanyQuotes as searchSharedQuotes } from "../../supabase/functions/_shared/mandyDocumentLookup";
import { documentMatches as sharedDocumentMatches } from "../../supabase/functions/_shared/mandyDocumentSearch";
import type { UserDb } from "../../supabase/functions/_shared/mandyAssistant";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const QUOTE = "33333333-3333-4333-8333-333333333301";
const INVOICE = "11111111-1111-4111-8111-111111111101";
const JOB = "44444444-4444-4444-8444-444444444401";
const OTHER = "55555555-5555-4555-8555-555555555501";

const built = "Built Construction Solutions (Pty) Ltd";

const storeRows = {
  quotes: [
    {
      id: QUOTE,
      company_id: COMPANY,
      quote_number: "Q-2026-0047",
      customer_name: built,
      status: "sent",
      archived_at: null,
      created_at: "2026-12-01T08:00:00Z",
      notes: "Attention: Wayne Moore.",
      reference_text: "Attn: Wayne Moore",
    },
    {
      id: OTHER,
      company_id: COMPANY,
      quote_number: "Q-2026-0078",
      customer_name: "Natasha Adriaan",
      status: "draft",
      archived_at: null,
      created_at: "2026-12-02T08:00:00Z",
      notes: "",
      reference_text: "",
    },
  ],
  invoices: [
    {
      id: INVOICE,
      company_id: COMPANY,
      invoice_number: "0010047",
      customer_name: built,
      status: "sent",
      archived_at: null,
      created_at: "2026-12-03T08:00:00Z",
      notes: "Attention: Wayne Moore.",
      customer_address: "1 Everzicht Fairwinds Road",
    },
  ],
  jobs: [
    {
      id: JOB,
      company_id: COMPANY,
      title: "Built Construction cassette install",
      status: "scheduled",
      address: "Durbanville",
      description: "Wayne Moore site",
      quote_id: QUOTE,
      invoice_id: INVOICE,
      customer_id: null,
      created_at: "2026-12-04T08:00:00Z",
    },
  ],
  quote_items: [],
  quote_areas: [],
  invoice_items: [],
  invoice_house_coverage: [],
  project_houses: [],
  customers: [],
};

function memoryDb(rows: Record<string, Record<string, unknown>[]>): UserDb {
  return {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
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
        order() { return api; },
        limit(n: number) { take = n; return api; },
        maybeSingle: async () => ({ data: null, error: null }),
        then(resolve: (v: unknown) => unknown) {
          const list = (rows[table] || []).filter((row) => filters.every((f) => f(row)));
          return Promise.resolve({ data: list.slice(0, take), error: null }).then(resolve);
        },
      };
      return api;
    },
    rpc: async () => ({ data: [], error: null }),
  };
}

describe("Mandy closest-name document search", () => {
  it("matches Build and Bolt Construction to Built Construction", () => {
    const hay = quoteHaystack(storeRows.quotes[0]);
    expect(documentMatches(hay, "Build")).toBe(true);
    expect(documentMatches(hay, "Bolt Construction")).toBe(true);
    expect(documentMatches(hay, "Wayne Moore")).toBe(true);
    expect(documentMatches(hay, "Wayne More")).toBe(true);
    expect(documentMatches(hay, "xyzzy")).toBe(false);
    expect(sharedDocumentMatches(hay, "Bolt Construction")).toBe(true);
  });

  it("returns the closest quote, invoice and job instead of no match", async () => {
    const db = memoryDb(storeRows);
    const quotes = await searchCompanyQuotes(db, "Bolt Construction", 8);
    expect(quotes.map((q) => q.quote_number)).toEqual(["Q-2026-0047"]);
    const invoices = await searchCompanyInvoices(db, "Build", 8);
    expect(invoices.map((i) => i.invoice_number)).toEqual(["0010047"]);
    const jobs = await searchCompanyJobs(db, "Bolt Construction", 8);
    expect(jobs.map((j) => j.id)).toEqual([JOB]);
    const shared = await searchSharedQuotes(db, "Build", 8, COMPANY);
    expect(shared[0]?.id).toBe(QUOTE);
    const miss = await searchCompanyQuotes(db, "xyzzy", 8);
    expect(miss).toEqual([]);
  });
});
