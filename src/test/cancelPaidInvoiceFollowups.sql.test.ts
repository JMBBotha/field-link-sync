import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261229210000_cancel_paid_invoice_followups.sql";
const OWNER = "aaaaaaaa-0000-0000-0000-0000000000a1";
const CT = "aaaaaaaa-0000-0000-0000-0000000000c1";
const IND = "aaaaaaaa-0000-0000-0000-0000000000c2";
const INV_PAID = "11111111-0000-0000-0000-000000000001";
const INV_OPEN = "11111111-0000-0000-0000-000000000002";
const INV_IND = "11111111-0000-0000-0000-000000000003";
const INV_VOID = "11111111-0000-0000-0000-000000000004";
const FU_PAID = "22222222-0000-0000-0000-000000000001";
const FU_OPEN = "22222222-0000-0000-0000-000000000002";
const FU_IND = "22222222-0000-0000-0000-000000000003";
const FU_VOID = "22222222-0000-0000-0000-000000000004";
const FU_APPROVE = "22222222-0000-0000-0000-000000000005";

const STUB = `
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.me (uid uuid);
INSERT INTO auth.me VALUES ('${OWNER}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;

CREATE TABLE public.companies (id uuid PRIMARY KEY, name text);
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  invoice_number text,
  customer_id uuid,
  customer_name text,
  customer_phone text,
  notes text,
  deposit_type text,
  deposit_amount numeric DEFAULT 0,
  due_date_manual boolean DEFAULT false,
  status text,
  archived_at timestamptz,
  grand_total numeric NOT NULL DEFAULT 0,
  sent_at timestamptz,
  sent_method text
);
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  amount numeric NOT NULL,
  status text
);
CREATE TABLE public.payment_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  customer_id uuid,
  customer_name text,
  customer_phone text,
  invoice_number text,
  amount_due numeric(12,2) NOT NULL DEFAULT 0,
  due_date date,
  days_late int,
  stage int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  channel text NOT NULL DEFAULT 'email',
  proposed_message text NOT NULL DEFAULT 'Hi',
  approved_message text,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  subject text,
  step text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION public._pf_amount_due(p_invoice uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT GREATEST(0, COALESCE(i.grand_total,0) - COALESCE((
    SELECT sum(p.amount) FROM public.payments p
     WHERE p.invoice_id = i.id AND COALESCE(p.status,'paid') IN ('paid','succeeded','completed')
  ),0))
  FROM public.invoices i WHERE i.id = p_invoice
$$;
CREATE FUNCTION public._inv_retention_waiting(p_invoice uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public._inv_due_eff(p_invoice uuid) RETURNS date LANGUAGE sql STABLE AS $$ SELECT NULL::date $$;
CREATE FUNCTION public._pf_invoice_sent(p_sent_at timestamptz, p_sent_method text, p_status text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
CREATE FUNCTION public._inv_step(p_company uuid, p_days int) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE FUNCTION public._hb_admins(p_company uuid) RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT ARRAY[]::uuid[] $$;
CREATE FUNCTION public._inv_rep(p_invoice uuid) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION public._hb_nudge(p_company uuid, p_kind text, p_id uuid, p_key text, p_n int, p_users uuid[], p_title text, p_body text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public._inv_subject(p_step text, p_no text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT p_no $$;
CREATE FUNCTION public._inv_message(p_step text, p_name text, p_no text, p_amount numeric, p_due date, p_company text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Hi' $$;
CREATE FUNCTION public._pf_owner(p_company uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public._pf_tone_ok(p_text text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
`;

describe("cancel paid invoice follow-up drafts", () => {
  let db: PGlite;

  const statusOf = async (id: string) =>
    (await db.query<{ status: string; decision_note: string | null }>(
      `SELECT status, decision_note FROM public.payment_followups WHERE id = '${id}'`,
    )).rows[0];

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(STUB);
    await db.exec(`
      INSERT INTO public.companies (id, name) VALUES ('${CT}', 'Massair CT'), ('${IND}', 'Massair Ind CC');
      INSERT INTO public.invoices (id, company_id, invoice_number, customer_name, status, grand_total, sent_at) VALUES
        ('${INV_PAID}', '${CT}', '0010024', 'WildePaardeJacht', 'paid', 1000, now()),
        ('${INV_OPEN}', '${CT}', '0010099', 'Cape Estates', 'sent', 800, now()),
        ('${INV_IND}', '${IND}', '0010020', 'Raymond Kark', 'sent', 500, now()),
        ('${INV_VOID}', '${CT}', '0010030', 'Void Client', 'void', 200, now());
      INSERT INTO public.payments (company_id, invoice_id, amount, status) VALUES
        ('${CT}', '${INV_PAID}', 1000, 'paid');
      INSERT INTO public.payment_followups (id, company_id, invoice_id, invoice_number, customer_name, amount_due, status, proposed_message) VALUES
        ('${FU_PAID}', '${CT}', '${INV_PAID}', '0010024', 'WildePaardeJacht', 1000, 'pending', 'Hi'),
        ('${FU_OPEN}', '${CT}', '${INV_OPEN}', '0010099', 'Cape Estates', 800, 'pending', 'Hi'),
        ('${FU_IND}', '${IND}', '${INV_IND}', '0010020', 'Raymond Kark', 500, 'approved', 'Hi'),
        ('${FU_VOID}', '${CT}', '${INV_VOID}', '0010030', 'Void Client', 200, 'pending', 'Hi'),
        ('${FU_APPROVE}', '${CT}', '${INV_PAID}', '0010024', 'WildePaardeJacht', 1000, 'pending', 'Hi');
    `);
    await db.exec(readFileSync(MIGRATION, "utf8"));
  });

  it("process_invoice_followups cancels pending/approved drafts on paid or void invoices and leaves other companies alone", async () => {
    await db.query(`SELECT public.process_invoice_followups()`);
    expect(await statusOf(FU_PAID)).toMatchObject({ status: "cancelled", decision_note: "invoice paid or void" });
    expect(await statusOf(FU_VOID)).toMatchObject({ status: "cancelled", decision_note: "invoice paid or void" });
    expect((await statusOf(FU_OPEN)).status).toBe("pending");
    expect((await statusOf(FU_IND)).status).toBe("approved");
  });

  it("a settling payment cancels that invoice's draft immediately", async () => {
    await db.query(`INSERT INTO public.payments (company_id, invoice_id, amount, status) VALUES ('${CT}', '${INV_OPEN}', 800, 'paid')`);
    expect(await statusOf(FU_OPEN)).toMatchObject({ status: "cancelled", decision_note: "invoice paid or void" });
    expect((await statusOf(FU_IND)).status).toBe("approved");
  });

  it("marking an invoice paid cancels its draft and does not touch the other company", async () => {
    await db.query(`UPDATE public.invoices SET status = 'sent', grand_total = 500 WHERE id = '${INV_IND}'`);
    expect((await statusOf(FU_IND)).status).toBe("approved");
    await db.query(`UPDATE public.invoices SET status = 'paid' WHERE id = '${INV_IND}'`);
    expect(await statusOf(FU_IND)).toMatchObject({ status: "cancelled", decision_note: "invoice paid or void" });
  });

  it("pf_decide refuses approval when the invoice is paid and cancels the draft", async () => {
    await db.query(`
      INSERT INTO public.payment_followups (id, company_id, invoice_id, invoice_number, customer_name, amount_due, status, proposed_message)
      VALUES ('${FU_APPROVE}', '${CT}', '${INV_PAID}', '0010024', 'WildePaardeJacht', 1000, 'pending', 'Hi')
      ON CONFLICT (id) DO UPDATE SET status = 'pending', decision_note = NULL
    `);
    const decided = await db.query<{ pf_decide: string }>(`SELECT public.pf_decide('${FU_APPROVE}', true, null, null, null) AS pf_decide`);
    expect(decided.rows[0].pf_decide).toMatch(/paid or void/);
    expect(await statusOf(FU_APPROVE)).toMatchObject({ status: "cancelled", decision_note: "invoice paid or void" });
  });
});
