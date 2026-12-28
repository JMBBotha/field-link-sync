import { describe, expect, it, vi, afterEach } from "vitest";
import { searchCompanyInvoices, searchCompanyQuotes, DOCUMENT_HIT_LIMIT } from "@/lib/mandy/documentLookup";
import { searchCompanyInvoices as searchSharedInvoices } from "../../supabase/functions/_shared/mandyDocumentLookup";
import { searchNeedles } from "@/lib/mandy/documentSearch";
import { MandyRealtimeSession, type RealtimeGrant } from "@/lib/mandy/realtimeClient";
import { TOOL_TIMEOUT_SAY } from "@/lib/mandy/realtimeTurn";
import type { UserDb } from "../../supabase/functions/_shared/mandyAssistant";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HOUSE_18 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INV_HOUSE_18 = "11111111-1111-4111-8111-111111111111";
const QUOTE_18 = "33333333-3333-4333-8333-333333333333";
const cape = "CAPE ESTATES PAARL (Pty) Ltd";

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
      project_house_id: HOUSE_18,
      project_house: { id: HOUSE_18, house_no: "18", project: { name: "Paarl Estate" } },
    },
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `22222222-2222-4222-8222-22222222222${i}`,
      company_id: COMPANY,
      invoice_number: `001003${i}`,
      customer_name: cape,
      status: "sent",
      archived_at: null,
      created_at: `2026-12-2${i}T08:00:00Z`,
      notes: `House ${30 + i}`,
      project_house_id: null,
      project_house: { house_no: String(30 + i), project: { name: "Paarl Estate" } },
    })),
  ],
  quotes: [
    {
      id: QUOTE_18,
      company_id: COMPANY,
      quote_number: "Q-2026-0018",
      customer_name: cape,
      status: "draft",
      archived_at: null,
      created_at: "2026-11-01T08:00:00Z",
      notes: "Quote for house number 18",
      reference_text: "H18",
      project_house_id: HOUSE_18,
      project_house: { house_no: "18", project: { name: "Paarl Estate" } },
    },
  ],
  quote_items: [{ quote_id: QUOTE_18, item_name: "House 18 install", description: "Supply and fit", notes: null }],
  invoice_items: [{ invoice_id: INV_HOUSE_18, description: "HOUSE 18 - CAPE ESTATES PAARL", line_name: "House 18", room_label: null }],
  project_houses: [{ id: HOUSE_18, company_id: COMPANY, house_no: "18", project_id: "p1" }],
  invoice_house_coverage: [],
  quote_areas: [],
  jobs: [],
  customers: [],
};

type Trace = { table: string; select: string; limit: number | null };

function memoryDb(rows: Record<string, Record<string, unknown>[]>, opts?: { delayMs?: number; failTable?: string; trace?: Trace[] }): UserDb {
  return {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let selected = "*";
      let take: number | null = null;
      const api: any = {
        select(cols?: string) { selected = String(cols || "*"); return api; },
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
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          opts?.trace?.push({ table, select: selected, limit: take });
          const run = async () => {
            if (opts?.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
            if (opts?.failTable === table) return { data: null, error: { message: `${table} unavailable` } };
            const list = (rows[table] || []).filter((row) => filters.every((f) => f(row)));
            return { data: list.slice(0, take ?? list.length), error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return api;
    },
    rpc: async () => ({ data: [], error: null }),
  };
}

describe("House 18 document lookup bounds", () => {
  it("uses tight needles for the spoken House 18 request", () => {
    const needles = searchNeedles("Can you open the invoice for house 18 please, if we have one?");
    expect(needles).toEqual(expect.arrayContaining(["house 18", "house number 18", "unit 18"]));
    expect(needles.join(" ")).not.toMatch(/Can you open/);
    expect(needles.length).toBeLessThanOrEqual(6);
  });

  it("finds House 18 with a bounded parallel query count and no 400-row scan", async () => {
    const trace: Trace[] = [];
    const db = memoryDb(storeRows, { delayMs: 25, trace });
    const started = Date.now();
    const hits = await searchCompanyInvoices(db, "Can you open the invoice for house 18 please, if we have one?", 8);
    const elapsed = Date.now() - started;
    expect(hits.map((h) => h.invoice_number)).toEqual(["0010016"]);
    expect(trace.length).toBeGreaterThan(0);
    expect(trace.length).toBeLessThanOrEqual(16);
    expect(trace.every((q) => q.limit != null && q.limit <= 120)).toBe(true);
    expect(trace.some((q) => q.limit === 400)).toBe(false);
    expect(trace.some((q) => /line_items/.test(q.select))).toBe(false);
    expect(trace.filter((q) => q.table === "invoice_items" && /invoice_id$/.test(q.select.replace(/\s/g, ""))).length).toBeLessThanOrEqual(1);
    expect(elapsed).toBeLessThan(500);
    expect(DOCUMENT_HIT_LIMIT).toBe(40);
  });

  it("finds invoice 0010016 and the House 18 quote without scanning recent rows", async () => {
    const numbered = await searchCompanyInvoices(memoryDb(storeRows), "0010016", 8);
    expect(numbered[0]?.id).toBe(INV_HOUSE_18);
    const quote = await searchCompanyQuotes(memoryDb(storeRows), "Cape Estates house 18", 8);
    expect(quote[0]?.id).toBe(QUOTE_18);
    const shared = await searchSharedInvoices(memoryDb(storeRows), "house 18", 8, COMPANY);
    expect(shared[0]?.id).toBe(INV_HOUSE_18);
  });

  it("surfaces a database error instead of returning an empty hang", async () => {
    await expect(searchCompanyInvoices(memoryDb(storeRows, { failTable: "invoices" }), "house 18", 8)).rejects.toThrow(/unavailable|Could not search invoices/);
  });
});

class FakeSocket {
  static OPEN = 1;
  static sockets: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number; reason: string; wasClean: boolean; target: FakeSocket }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.sockets.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(raw: string) {
    const msg = JSON.parse(raw);
    this.sent.push(msg);
    if (msg.type === "session.update") {
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ type: "session.updated" }) }));
    }
  }
  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000, reason: "", wasClean: true, target: this });
  }
}

function audioCtx() {
  const node = { connect() {}, disconnect() {}, onaudioprocess: null as any };
  return {
    state: "running",
    sampleRate: 48000,
    currentTime: 0,
    destination: {},
    resume: async () => undefined,
    createMediaStreamSource: () => node,
    createScriptProcessor: () => node,
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
    createBuffer: () => ({ duration: 0, getChannelData: () => new Float32Array(0) }),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {}, onended: null, buffer: null }),
  } as unknown as AudioContext;
}

function grant(): RealtimeGrant {
  return {
    token: "xai-realtime-client-secret-test",
    expires_at: Math.floor(Date.now() / 1000) + 600,
    url: "wss://api.x.ai/v1/realtime?model=grok-voice-latest",
    session: { tools: [{ name: "open_invoice" }] },
  };
}

describe("realtime House 18 tool completion", () => {
  afterEach(() => {
    FakeSocket.sockets = [];
    vi.unstubAllGlobals();
  });

  it("returns the House 18 invoice before the tool timeout and marks fillers", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const onReply = vi.fn();
    const db = memoryDb(storeRows, { delayMs: 15 });
    const session = new MandyRealtimeSession({
      fetchGrant: async () => grant(),
      execute: async (name, args) => {
        expect(name).toBe("open_invoice");
        const hits = await searchCompanyInvoices(db, String(args.ref || args.query || ""), 8);
        if (!hits.length) return { ok: false, message: "No invoice matching house 18." };
        return { ok: true, message: `Here is ${hits[0].invoice_number} for ${hits[0].customer_name}.` };
      },
      ensureHandler: async () => true,
      listToolNames: () => ["open_invoice"],
      onPhase: () => undefined,
      onLevel: () => undefined,
      onHeard: () => undefined,
      onReply,
      onChoices: () => undefined,
      onConfirm: () => undefined,
      onFatal: () => undefined,
      audioContext: audioCtx,
      mic: async () => ({ getAudioTracks: () => [] }) as unknown as MediaStream,
    }, { toolTimeoutMs: 800 });
    await session.start({ greeting: null });
    const ws = FakeSocket.sockets[0];
    ws.onmessage?.({ data: JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "Can you open the invoice for house 18 please, if we have one?" }) });
    ws.onmessage?.({ data: JSON.stringify({ type: "response.function_call_arguments.done", name: "open_invoice", call_id: "inv18", arguments: "{\"ref\":\"house 18\"}" }) });
    ws.onmessage?.({ data: JSON.stringify({ type: "response.done" }) });
    await vi.waitFor(() => expect(onReply.mock.calls.some((c) => String(c[0]).includes("0010016"))).toBe(true), { timeout: 1500 });
    expect(onReply.mock.calls.map((c) => c[0]).join(" ")).not.toContain(TOOL_TIMEOUT_SAY);
    expect(ws.sent.some((m) => m.type === "conversation.item.create" && m.item?.type === "function_call_output" && m.item?.call_id === "inv18")).toBe(true);
    session.stop();
  });

  it("sends a clean error output when invoice lookup fails", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const onReply = vi.fn();
    const session = new MandyRealtimeSession({
      fetchGrant: async () => grant(),
      execute: async () => {
        try {
          await searchCompanyInvoices(memoryDb(storeRows, { failTable: "invoices" }), "house 18", 8);
          return { ok: true, message: "unexpected" };
        } catch (e) {
          return { ok: false, message: `Could not load invoices: ${e instanceof Error ? e.message : e}` };
        }
      },
      ensureHandler: async () => true,
      listToolNames: () => ["open_invoice"],
      onPhase: () => undefined,
      onLevel: () => undefined,
      onHeard: () => undefined,
      onReply,
      onChoices: () => undefined,
      onConfirm: () => undefined,
      onFatal: () => undefined,
      audioContext: audioCtx,
      mic: async () => ({ getAudioTracks: () => [] }) as unknown as MediaStream,
    }, { toolTimeoutMs: 800 });
    await session.start({ greeting: null });
    const ws = FakeSocket.sockets[0];
    ws.onmessage?.({ data: JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "Yes, I did." }) });
    ws.onmessage?.({ data: JSON.stringify({ type: "response.function_call_arguments.done", name: "open_invoice", call_id: "inv18b", arguments: "{\"ref\":\"Cape Estates house 18\"}" }) });
    ws.onmessage?.({ data: JSON.stringify({ type: "response.done" }) });
    await vi.waitFor(() => expect(onReply.mock.calls.some((c) => /Could not load invoices/.test(String(c[0])))).toBe(true), { timeout: 1500 });
    expect(onReply.mock.calls.map((c) => c[0]).join(" ")).not.toContain(TOOL_TIMEOUT_SAY);
    session.stop();
  });
});
