import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261223060000_pre_onboarding_security.sql", "utf8");
const rollback = readFileSync("supabase/rollback/20261223060000_pre_onboarding_security_rollback.sql", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");

describe("pre-onboarding security migration", () => {
  it("enables RLS and strips anon access on the bank alert tables", () => {
    expect(sql).toMatch(/ALTER TABLE public\.fnb_alert_movements ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/ALTER TABLE public\.bank_waiting_payments ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.fnb_alert_movements FROM anon, authenticated, PUBLIC/);
    expect(sql).toMatch(/REVOKE ALL ON public\.bank_waiting_payments FROM anon, authenticated, PUBLIC/);
    expect(sql).toMatch(/GRANT SELECT ON public\.fnb_alert_movements TO authenticated/);
    expect(sql).toMatch(/_acct_is_office\(company_id\)/);
  });

  it("scopes audit_log, admin_settings, usage events, and applicant emails", () => {
    expect(sql).toMatch(/company_id = public\.caller_company_id\(\)/);
    expect(sql).toMatch(/company_id IS NULL/);
    expect(sql).toMatch(/361bf031-9cdb-4d7f-9bde-9eb95fa4725e/);
    expect(sql).toMatch(/DROP POLICY IF EXISTS "Users can insert their own audit entries"/);
    expect(sql).toMatch(/Platform owner can view settings/);
    expect(sql).toMatch(/broadcast_radius_sales/);
    expect(sql).toMatch(/Platform owner can read usage events/);
    expect(sql).toMatch(/AND public\.is_platform_owner\(\)/);
    expect(sql).not.toMatch(/UPDATE public\.audit_log/);
  });

  it("locks is_platform_owner to Johan's account only", () => {
    expect(sql).toMatch(/johan@0800becool\.co\.za/);
    expect(sql).not.toMatch(/get_user_company_id\(auth\.uid\(\)\) = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'/);
    expect(sql).not.toMatch(/p4_is_platform\(\)/);
  });

  it("ships matching rollback SQL", () => {
    expect(rollback).toMatch(/DISABLE ROW LEVEL SECURITY/);
    expect(rollback).toMatch(/p4_is_platform\(\)/);
    expect(rollback).toMatch(/has_role\(auth\.uid\(\), 'admin'::app_role\)/);
  });
});

describe("edge function JWT gate", () => {
  it("turns verify_jwt on for staff-only functions that already check the login", () => {
    for (const name of [
      "ai-suggest-quote",
      "generate-product-description",
      "lookup-ac-unit-specs",
      "create-reminder-call",
      "send-reminder-email",
      "parse-price-list",
      "enhance-pdf-page",
      "enhance-image",
      "send-quote-email",
      "parse-pdf-with-grok",
      "parse-brochure-grok",
      "assistant-tools",
      "hello",
      "test-ping",
      "mandy-realtime",
      "mandy-handoff",
      "send-purchase-order",
      "find-product-image",
      "find-unit-photo",
    ]) {
      expect(config).toMatch(new RegExp(`\\[functions\\.${name}\\]\\nverify_jwt = true`));
    }
  });

  it("keeps public webhooks and lead forms on verify_jwt = false", () => {
    for (const name of [
      "yoco-webhook",
      "unsubscribe",
      "receive-website-lead",
      "shop-prices",
      "shop-checkout",
      "twilio-whatsapp-webhook",
      "ingest-fnb-alert",
      "vapi-server-event",
    ]) {
      expect(config).toMatch(new RegExp(`\\[functions\\.${name}\\]\\nverify_jwt = false`));
    }
  });

  it("requires the Vapi secret on the previously open server-event and lead intake", () => {
    const vapi = readFileSync("supabase/functions/vapi-server-event/index.ts", "utf8");
    const lead = readFileSync("supabase/functions/receive-vapi-lead/index.ts", "utf8");
    expect(vapi).toMatch(/x-vapi-secret/);
    expect(vapi).toMatch(/providedSecret !== expectedSecret/);
    expect(lead).toMatch(/apiKey !== expectedKey/);
    expect(lead).not.toMatch(/may omit it/);
  });
});
