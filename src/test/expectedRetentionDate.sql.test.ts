import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const IND = "7b0a1ac1-de4c-57c2-9274-49afe4344719";
const ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INV = "131cc614-9800-5f36-b3fd-7456e6069657";
const OTHER = "96f4435f-6384-533c-b932-8538da4cf71b";

describe("expected retention date", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid);
      INSERT INTO auth.me VALUES ('${ADMIN}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE FUNCTION public.is_accounts_bot(uid uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.is_sales_rep(uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.is_field_tech_only(uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.can_update_company(u uuid, c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid AND c = '${CT}'::uuid $$;
      CREATE FUNCTION public._pay_expect_admin(p_company uuid) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        IF auth.uid() IS NULL OR NOT public.can_update_company(auth.uid(), p_company) THEN
          RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
        END IF;
      END $$;
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY, company_id uuid, status text, grand_total numeric,
        expected_deposit_date date, expected_final_date date, expected_retention_date date
      );
      CREATE TABLE public.payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, amount numeric, status text
      );
      CREATE TABLE public.pay_expect_invoice (
        invoice_id uuid, part text, company_id uuid, expected_on date, updated_at timestamptz DEFAULT now(), updated_by uuid,
        PRIMARY KEY (invoice_id, part)
      );
      CREATE TABLE public.cf_receipts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, invoice_id uuid, part text,
        amount_incl numeric, expected_date date, status text, dates_edited boolean DEFAULT false
      );
      INSERT INTO public.invoices VALUES
        ('${INV}', '${CT}', 'partially_paid', 76426.79, DATE '2026-11-01', NULL, NULL),
        ('${OTHER}', '${IND}', 'partially_paid', 33292.67, NULL, NULL, NULL);
      INSERT INTO public.payments (invoice_id, amount, status) VALUES ('${INV}', 38213.40, 'paid'), ('${INV}', 34392.06, 'paid');
      INSERT INTO public.cf_receipts (company_id, invoice_id, part, amount_incl, expected_date, status)
        VALUES ('${CT}', '${INV}', 'deposit', 38213.40, DATE '2026-11-01', 'received'),
               ('${CT}', '${INV}', 'final', 38213.39, NULL, 'expected');
    `);
    await db.exec(readFileSync("supabase/migrations/20261220220000_expected_retention_date.sql", "utf8"));
  });

  it("saves a retention date without changing the deposit date, amounts, or statuses", async () => {
    await db.query(`SELECT public.set_invoice_expected_part_date('${INV}', 'retention', DATE '2027-01-20')`);
    const inv = await db.query<{ expected_deposit_date: string; expected_retention_date: string; expected_final_date: string | null; status: string; grand_total: string }>(
      `SELECT expected_deposit_date::text, expected_retention_date::text, expected_final_date::text, status, grand_total::text FROM public.invoices WHERE id = '${INV}'`,
    );
    expect(inv.rows[0].expected_retention_date).toBe("2027-01-20");
    expect(inv.rows[0].expected_deposit_date).toBe("2026-11-01");
    expect(inv.rows[0].expected_final_date).toBeNull();
    expect(inv.rows[0].status).toBe("partially_paid");
    expect(Number(inv.rows[0].grand_total)).toBeCloseTo(76426.79, 2);
    const paid = await db.query<{ n: string; total: string }>(`SELECT count(*)::text AS n, sum(amount)::text AS total FROM public.payments WHERE invoice_id = '${INV}'`);
    expect(paid.rows[0].n).toBe("2");
    expect(Number(paid.rows[0].total)).toBeCloseTo(72605.46, 2);
    const receipt = await db.query<{ status: string; amount_incl: string; expected_date: string }>(
      `SELECT status, amount_incl::text, expected_date::text FROM public.cf_receipts WHERE invoice_id = '${INV}' AND part = 'final'`,
    );
    expect(receipt.rows[0].status).toBe("expected");
    expect(Number(receipt.rows[0].amount_incl)).toBeCloseTo(38213.39, 2);
    expect(receipt.rows[0].expected_date).toBe("2027-01-20");
  });

  it("does not let Massair CT change a Massair Ind CC invoice", async () => {
    await expect(db.query(`SELECT public.set_invoice_expected_part_date('${OTHER}', 'deposit', DATE '2026-12-15')`)).rejects.toThrow(/not allowed/);
    const other = await db.query<{ expected_deposit_date: string | null }>(`SELECT expected_deposit_date::text FROM public.invoices WHERE id = '${OTHER}'`);
    expect(other.rows[0].expected_deposit_date).toBeNull();
  });
});
