import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRecencyIntent, isRecencyRef, recencyAction } from "@/lib/mandy/recencyIntent";
import { pickWarmFemaleVoice } from "@/lib/mandy/synthVoice";
import { parseNavigateUtterance, resolveNavigation, type NavActor, type NavHit, type NavSearch } from "@/lib/mandy/navigateTo";
import { indexAppRoutes } from "@/lib/mandy/routeIndex";
import { validateToolArgs } from "../../supabase/functions/_shared/mandyGuard";
import { parseRecencyIntent as parseServerRecency } from "../../supabase/functions/_shared/mandyRecency";
import { runReadTool, type AssistantCtx, type UserDb } from "../../supabase/functions/_shared/mandyAssistant";
import { runAssistantChat } from "../../supabase/functions/_shared/mandyAssistantRuntime";
import { prepareRealtimeSession, NAVIGATE_RULE, MANDY_REALTIME_VOICE } from "../../supabase/functions/_shared/mandyRealtime";
import { toolAllowed } from "../../supabase/functions/_shared/mandyPolicy";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INV_OLD = "11111111-1111-4111-8111-111111111111";
const INV_NEW = "22222222-2222-4222-8222-222222222222";
const QUOTE_OLD = "33333333-3333-4333-8333-333333333333";
const QUOTE_NEW = "44444444-4444-4444-8444-444444444444";
const JOB = "55555555-5555-4555-8555-555555555555";
const CLIENT = "66666666-6666-4666-8666-666666666666";

const ctx: AssistantCtx = {
  userId: "77777777-7777-4777-8777-777777777777",
  companyId: COMPANY,
  companyName: "Massair CT",
  tier: "admin",
  isPlatformOwner: false,
};

const admin: NavActor = { ready: true, roles: ["admin"], salesRep: false, platformOwner: true, companyOwner: true };
const routes = indexAppRoutes(readFileSync("src/App.tsx", "utf8"));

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
        not(col: string, op: string, val: unknown) {
          if (op === "is" && val === null) filters.push((row) => row[col] != null);
          return api;
        },
        or() { return api; },
        order(col: string, opts?: { ascending?: boolean }) {
          sortCol = col;
          sortAsc = opts?.ascending !== false;
          return api;
        },
        limit(n: number) { take = n; return api; },
        maybeSingle: async () => {
          const list = sorted();
          return { data: list[0] ?? null, error: null };
        },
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

const store = () => memoryDb({
  invoices: [
    { id: INV_OLD, company_id: COMPANY, invoice_number: "0010001", customer_name: "Older", status: "sent", grand_total: 100, archived_at: null, created_at: "2026-12-01T08:00:00Z", issue_date: "2026-12-01", sent_at: "2026-12-01T09:00:00Z", line_items: [{ description: "Call-out", quantity: 1, amount: 100 }] },
    { id: INV_NEW, company_id: COMPANY, invoice_number: "0010099", customer_name: "Cape Estates", status: "draft", grand_total: 2500, archived_at: null, created_at: "2026-12-28T08:00:00Z", issue_date: "2026-12-28", sent_at: null, line_items: [{ description: "Samsung 12K", quantity: 1, amount: 2500 }] },
    { id: "88888888-8888-4888-8888-888888888888", company_id: OTHER, invoice_number: "0099999", customer_name: "Other Co", status: "sent", grand_total: 9, archived_at: null, created_at: "2026-12-29T08:00:00Z", issue_date: "2026-12-29", sent_at: "2026-12-29T08:00:00Z", line_items: [] },
  ],
  quotes: [
    { id: QUOTE_OLD, company_id: COMPANY, quote_number: "Q-2026-0001", customer_name: "Older", status: "sent", total: 10, archived_at: null, created_at: "2026-12-01T08:00:00Z", public_token: "old" },
    { id: QUOTE_NEW, company_id: COMPANY, quote_number: "Q-2026-0079", customer_name: "Hennie", status: "draft", total: 19883, archived_at: null, created_at: "2026-12-27T08:00:00Z", public_token: "tok" },
  ],
  quote_items: [
    { quote_id: QUOTE_NEW, item_name: "Samsung 12K", quantity: 1, total_price: 19883, parent_item_id: null, sort_order: 1 },
  ],
  jobs: [
    { id: JOB, company_id: COMPANY, title: "Install lounge", status: "scheduled", scheduled_for: "2026-12-28T08:00:00Z", created_at: "2026-12-28T07:00:00Z" },
  ],
  customers: [
    { id: CLIENT, company_id: COMPANY, name: "Cape Estates", city: "Cape Town", phone: "0825550101", updated_at: "2026-12-28T10:00:00Z" },
  ],
  company_profiles: [{ company_id: COMPANY, is_default: true, email: "office@example.com", whatsapp: "27820000000" }],
});

describe("recency phrases", () => {
  const phrases = [
    ["open the last invoice we did", "invoice"],
    ["show me the latest invoice", "invoice"],
    ["what was the last invoice we sent?", "invoice"],
    ["open the last quote we did", "quote"],
    ["latest quote", "quote"],
    ["latest estimate", "quote"],
    ["last job", "job"],
    ["most recent client", "client"],
  ] as const;

  it("parses last/latest requests on both browser and server copies", () => {
    for (const [text, entity] of phrases) {
      expect(parseRecencyIntent(text)?.entity, text).toBe(entity);
      expect(parseServerRecency(text)?.entity, text).toBe(entity);
    }
    expect(parseRecencyIntent("what was the last invoice we sent?")?.sent).toBe(true);
    expect(parseRecencyIntent("open Hennie's last invoice")).toBeNull();
    expect(parseRecencyIntent("open invoice 0010099")).toBeNull();
    expect(isRecencyRef("latest")).toBe(true);
    expect(recencyAction({ entity: "invoice" })).toBe("open_last_invoice");
  });

  it("leaves last invoice to the recency tools, not a name search", () => {
    expect(parseNavigateUtterance("open the last invoice we did")).toBeNull();
    expect(parseNavigateUtterance("open the last quote")).toBeNull();
  });
});

describe("assistant latest lookup", () => {
  it("lets search_invoices run with latest and no query", () => {
    expect(validateToolArgs("search_invoices", { latest: true }).ok).toBe(true);
    expect(validateToolArgs("search_invoices", { query: "last invoice" }).ok).toBe(true);
    expect(validateToolArgs("search_invoices", {}).ok).toBe(true);
    expect(validateToolArgs("search_quotes", { latest: true }).ok).toBe(true);
    expect(validateToolArgs("search_catalogue", {}).ok).toBe(false);
  });

  it("returns the newest company invoice card for latest=true", async () => {
    const out = await runReadTool(store(), ctx, "search_invoices", { latest: true, limit: 1 });
    expect(out.ok).toBe(true);
    expect(out.cards[0]?.id).toBe(INV_NEW);
    expect(out.cards[0]?.title).toBe("0010099");
    expect(out.cards[0]?.subtitle).toBe("Cape Estates");
    expect(out.cards[0]?.share?.kind).toBe("invoice");
    expect(out.cards[0]?.lines?.[0]).toMatch(/Samsung 12K/);
    expect(out.message).toMatch(/0010099/);
  });

  it("returns the newest quote for latest quote", async () => {
    const out = await runReadTool(store(), ctx, "search_quotes", { latest: true, limit: 1 });
    expect(out.cards[0]?.id).toBe(QUOTE_NEW);
    expect(out.cards[0]?.share?.kind).toBe("quote");
  });

  it("opens last job and most recent client without a name", async () => {
    const job = await runReadTool(store(), ctx, "search_jobs", { latest: true });
    expect(job.cards[0]?.id).toBe(JOB);
    const client = await runReadTool(store(), ctx, "search_customers", { latest: true });
    expect(client.cards[0]?.id).toBe(CLIENT);
  });

  it("answers open the last invoice we did without calling the model", async () => {
    let called = 0;
    const out = await runAssistantChat({
      db: store(),
      ctx,
      messages: [{ role: "user", content: "open the last invoice we did" }],
      confirmSecret: "secret",
      xaiKey: "x",
      model: "grok",
      callModel: async () => {
        called += 1;
        return { kind: "text", text: "Which client?" };
      },
    });
    expect(called).toBe(0);
    expect("cards" in out && out.cards[0]?.id).toBe(INV_NEW);
    expect("text" in out && out.text).toMatch(/0010099/);
  });

  it("answers latest quote on the assistant chat path", async () => {
    const out = await runAssistantChat({
      db: store(),
      ctx,
      messages: [{ role: "user", content: "latest quote" }],
      confirmSecret: "secret",
      xaiKey: "x",
      model: "grok",
      callModel: async () => ({ kind: "text", text: "Which client?" }),
    });
    expect("cards" in out && out.cards[0]?.id).toBe(QUOTE_NEW);
  });
});

describe("realtime recency tools and voice", () => {
  it("tells realtime Mandy to open the last invoice with no name or number", () => {
    expect(NAVIGATE_RULE).toMatch(/open_last_invoice/);
    expect(NAVIGATE_RULE).toMatch(/Never ask for a client name or document number/);
    const agent = readFileSync("supabase/functions/mandy-agent/index.ts", "utf8");
    expect(agent).toMatch(/open_last_invoice/);
    expect(toolAllowed("admin", "open_last_invoice")).toBe(true);
    expect(toolAllowed("office", "open_latest_invoice")).toBe(true);
    expect(toolAllowed("sales", "open_last_quote")).toBe(true);
  });

  it("pins Mandy to Carina at 1.0x, which xAI Realtime lists as a built-in voice", () => {
    expect(MANDY_REALTIME_VOICE).toBe("carina");
    const prepared = prepareRealtimeSession({
      tier: "admin",
      parent: false,
      botName: "Mandy",
      companyName: "Massair",
      context: {},
      tools: [{ type: "function", function: { name: "open_last_invoice", description: "last invoice", parameters: { type: "object", properties: {} } } }],
    });
    expect(prepared.session.voice).toBe("carina");
    expect(prepared.session.audio.output.speed).toBe(1);
    expect(prepared.session.instructions).toMatch(/last invoice/);
  });

  it("picks a warm female English browser voice for the speechSynthesis fallback", () => {
    const picked = pickWarmFemaleVoice([
      { name: "Google UK English Male", lang: "en-GB" },
      { name: "Samantha", lang: "en-US" },
      { name: "Google UK English Female", lang: "en-GB" },
    ]);
    expect(picked?.name).toMatch(/Female|Samantha/);
  });
});

describe("navigate_to latest invoice", () => {
  it("opens the newest invoice when the query is latest", async () => {
    const search: NavSearch = {
      search: async (entity, query) => {
        expect(entity).toBe("invoice");
        expect(query).toBe("latest");
        const hit: NavHit = { id: INV_NEW, entity: "invoice", reference: "0010099", chip: "0010099 · Cape Estates" };
        return [hit];
      },
    };
    const out = await resolveNavigation({ entity: "invoice", query: "latest" }, { actor: admin, routes, search });
    expect(out.kind).toBe("go");
    if (out.kind === "go") expect(out.route).toBe(`/admin/invoices/${INV_NEW}`);
  });
});
