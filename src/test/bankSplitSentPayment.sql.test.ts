import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const BOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INV = "c313ea6b-83e7-4471-a59b-ff69a101ed68";
const LINE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("bank payment on an invoice marked sent after the money arrived", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid);
      INSERT INTO auth.me VALUES ('${BOT}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE FUNCTION public._walda_co() RETURNS uuid LANGUAGE sql AS $$ SELECT '${CT}'::uuid $$;
      CREATE FUNCTION public._acct_office_check(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
      CREATE FUNCTION public._bot_audit(uuid, text, text, uuid, jsonb, jsonb) RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
      CREATE FUNCTION public.invoice_amount_credited(uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT 0::numeric $$;
      CREATE FUNCTION public._bank_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(coalesce(t,''), '[^a-z0-9]', '', 'g')) $$;
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY, company_id uuid, invoice_number text, customer_name text, status text,
        grand_total numeric, issue_date date, due_date date
      );
      CREATE TABLE public.payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, amount numeric, method text, reference text,
        payment_date date, gateway text, status text, company_id uuid, created_by uuid
      );
      CREATE TABLE public.bank_lines (
        id uuid PRIMARY KEY, company_id uuid, amount numeric, description text, reference text, txn_date date,
        status text DEFAULT 'new', matched_payment_id uuid, matched_expense_id uuid, created_record boolean DEFAULT false,
        matched_by uuid, matched_at timestamptz, note text
      );
      CREATE TABLE public.expenses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, expense_date date, supplier_name text,
        category text, description text, amount_incl numeric, vat_claimable boolean, reference text, source text, source_id uuid, created_by uuid, status text DEFAULT 'active'
      );
      INSERT INTO public.invoices VALUES ('${INV}', '${CT}', '0010029', 'CAPE ESTATES PAARL (Pty) Ltd', 'draft', 11920.66, DATE '2026-12-09', DATE '2026-12-16');
      INSERT INTO public.bank_lines (id, company_id, amount, description, reference, txn_date, status)
      VALUES ('${LINE}', '${CT}', 190518.06, 'Cape Estates 2 Dec', 'Investecpbcape Estat', DATE '2026-12-02', 'new');
    `);
    await db.exec(readFileSync("supabase/migrations/20261220213000_bank_split_sent_invoice_payment.sql", "utf8"));
  });

  it("refuses the payment while the invoice is still a draft", async () => {
    await expect(db.query(`SELECT public.walda_record_payment('${INV}', 10728.59, 'eft', 'Cape 2 Dec', DATE '2026-12-02', '${LINE}')`))
      .rejects.toThrow(/draft/i);
  });

  it("the daily tick leaves a combined receipt unmatched instead of booking the full claim", async () => {
    await db.exec(`UPDATE public.invoices SET status = 'sent' WHERE id = '${INV}'`);
    const tick = await db.query<{ bank_allocate_tick: { allocated: number } }>(`SELECT public.bank_allocate_tick('${CT}')`);
    expect(Number((tick.rows[0].bank_allocate_tick as any).allocated)).toBe(0);
    const paid = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${INV}'`);
    expect(paid.rows[0].n).toBe("0");
  });

  it("after mark-as-sent, books the retention slice and leaves the rest of the bank line open", async () => {
    await db.exec(`UPDATE public.invoices SET status = 'sent' WHERE id = '${INV}'`);
    const booked = await db.query<{ walda_record_payment: { amount: number } }>(
      `SELECT public.walda_record_payment('${INV}', 10728.59, 'eft', 'Cape 2 Dec', DATE '2026-12-02', '${LINE}')`,
    );
    expect(Number((booked.rows[0].walda_record_payment as any).amount)).toBeCloseTo(10728.59, 2);
    const line = await db.query<{ status: string; allocated_amount: string }>(`SELECT status, allocated_amount FROM public.bank_lines WHERE id = '${LINE}'`);
    expect(line.rows[0].status).toBe("new");
    expect(Number(line.rows[0].allocated_amount)).toBeCloseTo(10728.59, 2);
    const paid = await db.query<{ amount: string }>(`SELECT amount FROM public.payments WHERE invoice_id = '${INV}' AND status = 'paid'`);
    expect(Number(paid.rows[0].amount)).toBeCloseTo(10728.59, 2);
    const left = await db.query<{ n: string }>(`SELECT (11920.66 - 10728.59)::text AS n`);
    expect(Number(left.rows[0].n)).toBeCloseTo(1192.07, 2);
  });
});
