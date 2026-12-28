import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assistantToolAllowed, isDeniedTool, validateToolArgs } from "../../supabase/functions/_shared/mandyGuard";
import { runReadTool, type AssistantCtx, type UserDb } from "../../supabase/functions/_shared/mandyAssistant";
import { mailtoHref, waDigits, whatsappHref } from "@/lib/mandy/shareCards";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const QUOTE = "22222222-2222-4222-8222-222222222222";
const CUSTOMER = "33333333-3333-4333-8333-333333333333";

const ctx: AssistantCtx = {
  userId: "11111111-1111-4111-8111-111111111111",
  companyId: COMPANY,
  companyName: "Massair CT",
  tier: "admin",
  isPlatformOwner: false,
};

function db(): UserDb & { writes: string[] } {
  const writes: string[] = [];
  const rows: Record<string, Record<string, unknown>[]> = {
    quotes: [{ id: QUOTE, company_id: COMPANY, quote_number: "Q-2026-0063", customer_name: "Yaseen Patel", customer_id: CUSTOMER, status: "sent", total: 19883, public_token: "tok", archived_at: null }],
    customers: [{ id: CUSTOMER, company_id: COMPANY, name: "Yaseen Patel", email: "yaseen@example.com", phone: "0825550101" }],
    company_profiles: [{ company_id: COMPANY, is_default: true, email: null, whatsapp: null }],
  };
  return {
    writes,
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const api: any = {
        select() { return api; },
        insert() { writes.push(`insert:${table}`); return api; },
        update() { writes.push(`update:${table}`); return api; },
        eq(col: string, val: unknown) { filters.push((row) => row[col] === val); return api; },
        neq() { return api; },
        is() { return api; },
        not() { return api; },
        or() { return api; },
        order() { return api; },
        limit() { return api; },
        maybeSingle: async () => ({ data: (rows[table] || []).find((row) => filters.every((f) => f(row))) ?? null, error: null }),
        then(resolve: (v: unknown) => unknown) {
          return Promise.resolve({ data: (rows[table] || []).filter((row) => filters.every((f) => f(row))), error: null }).then(resolve);
        },
      };
      return api;
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

describe("shareable draft cards", () => {
  it("keeps send tools off Mandy's allowlist", () => {
    for (const name of ["whatsapp_quote", "whatsapp_invoice", "send_email", "email_quote"]) {
      expect(isDeniedTool(name) || !assistantToolAllowed("admin", name)).toBe(true);
    }
    expect(assistantToolAllowed("admin", "draft_message")).toBe(true);
    expect(assistantToolAllowed("sales", "prepare_quote_share")).toBe(true);
    expect(assistantToolAllowed("sales", "prepare_invoice_share")).toBe(false);
  });

  it("prepares a quote card without writing or sending", async () => {
    const store = db();
    const out = await runReadTool(store, ctx, "prepare_quote_share", { quote_id: QUOTE });
    expect(out.ok).toBe(true);
    expect(out.cards[0]?.share?.kind).toBe("quote");
    expect(out.cards[0]?.share?.publicToken).toBe("tok");
    expect(out.cards[0]?.share?.emailSetupHint).toMatch(/Email settings need setup/);
    expect(store.writes).toEqual([]);
  });

  it("drops an editable draft and never sends it", async () => {
    expect(validateToolArgs("draft_message", { body: "Hi Yaseen", channel: "sms" }).ok).toBe(false);
    const store = db();
    const out = await runReadTool(store, ctx, "draft_message", { body: "Hi Yaseen, your quote is ready.", customer_id: CUSTOMER, subject: "Quote" });
    expect(out.cards[0]?.kind).toBe("draft");
    expect(out.message).toMatch(/Nothing has been sent/);
    expect(store.writes).toEqual([]);
  });

  it("builds mailto and wa.me fallbacks for a human tap", () => {
    expect(waDigits("0825550101")).toBe("27825550101");
    expect(whatsappHref({ kind: "draft", phone: "0825550101", emailReady: false, whatsappReady: false }, "Hello")).toContain("https://wa.me/27825550101?text=");
    expect(mailtoHref({ kind: "draft", email: "yaseen@example.com", emailReady: false, whatsappReady: false }, "Hello", "Quote")).toContain("mailto:");
  });

  it("never auto-sends from the assistant runtime", () => {
    const runtime = readFileSync("supabase/functions/_shared/mandyAssistantRuntime.ts", "utf8");
    const assistant = readFileSync("supabase/functions/_shared/mandyAssistant.ts", "utf8");
    expect(runtime).not.toMatch(/send-quote-email|send_invoices_email|wa\.me/);
    expect(assistant).not.toMatch(/send-quote-email|send_invoices_email/);
    const ui = readFileSync("src/components/mandy/MandyDockView.tsx", "utf8");
    expect(ui).toContain("mandy-share-email");
    expect(ui).toContain("emailFromCard");
  });
});
