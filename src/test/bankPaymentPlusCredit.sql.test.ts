import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const IND = "7b0a1ac1-de4c-57c2-9274-49afe4344719";
const BOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CUST = "f307c37b-60e0-4d63-98cf-641f68edb8f5";
const IND_CUST = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const INV_32 = "051e741c-e2ca-4a60-be57-9197bc55b112";
const INV_36 = "25a1d3f4-6f40-48bd-a15e-f240b93e04d1";
const PAY_DEP = "f6a8234f-f514-4404-a110-43914cfab944";
const PAY_FINAL = "0c898bd6-0255-4802-8361-51525748f6ca";
const PAY_NEXT = "127c1e84-4a75-43dc-940f-2a1d3526d924";
const LINE = "d8806136-396f-40ea-acbf-bad09aee6c4a";
const IND_INV = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const IND_NEXT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const IND_PAY = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TWIN_INV = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TWIN_NEXT = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const TWIN_PAY = "12121212-1212-4121-8121-121212121212";
const TWIN_LINE = "13131313-1313-4131-8131-131313131313";

const CREDIT_LINE = {
  amount: -62.77,
  description: "Credit of R 72.18 incl VAT held on account from the overpayment on invoice 0010032, applied to this installation (R 62.77 excl VAT).",
  line_name: "Credit: overpayment on invoice 0010032",
  line_type: "item",
  name: "Credit: overpayment on invoice 0010032",
  quantity: 1,
  rate: -62.77,
  unit_price: -62.77,
  vat_rate: 15,
};
const INV_36_LINES = [
  {
    name: "Midea Unicool E1A 12,000 BTU inverter midwall",
    rate: 6830.41,
    amount: 6830.41,
    quantity: 1,
    vat_rate: 15,
    line_name: "Midea Unicool E1A 12,000 BTU inverter midwall",
    line_type: "item",
    product_id: "0b21f7f6-5241-41df-849a-1b102eaf843d",
    unit_price: 6830.41,
    description: "INVERTER 12000 BTU HEATPUMP MIDWALL - R32 - UNICOOL E1A",
  },
  {
    name: "Back-to-back installation, 12,000 BTU (labour and materials)",
    rate: 3043.48,
    amount: 3043.48,
    quantity: 1,
    vat_rate: 15,
    line_name: "Back-to-back installation, 12,000 BTU (labour and materials)",
    line_type: "installation",
    unit_price: 3043.48,
    description: "Standard back-to-back installation per unit, labour and standard installation materials.",
  },
  CREDIT_LINE,
];

describe("bank allocation links a receipt that is a recorded payment plus an applied overpayment credit", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid);
      INSERT INTO auth.me VALUES ('${BOT}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE FUNCTION public._acct_office_check(uuid) RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
          IF auth.uid() IS NULL THEN RAISE EXCEPTION 'office check needs a user'; END IF;
        END $$;
      CREATE FUNCTION public.invoice_amount_credited(uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT 0::numeric $$;
      CREATE FUNCTION public._bank_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(coalesce(t,''), '[^a-z0-9]', '', 'g')) $$;
      CREATE TABLE public.company_profiles (company_id uuid PRIMARY KEY, account_number text);
      CREATE TABLE public.cf_bank_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, account_ref text);
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY, company_id uuid, invoice_number text, customer_id uuid, customer_name text, status text,
        grand_total numeric, tax_rate numeric DEFAULT 15, line_items jsonb DEFAULT '[]'::jsonb, issue_date date, due_date date,
        sent_method text, sent_channel text, sent_note text, sent_at timestamptz, updated_at timestamptz
      );
      CREATE TABLE public.invoice_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, description text, line_name text,
        amount numeric, vat_rate numeric DEFAULT 15, vat_amount numeric
      );
      CREATE TABLE public.payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, amount numeric, method text, reference text,
        payment_date date, gateway text, status text, company_id uuid, created_by uuid
      );
      CREATE TABLE public.bank_lines (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, amount numeric, description text, reference text, txn_date date,
        status text DEFAULT 'new', matched_payment_id uuid, matched_expense_id uuid, matched_bill_payment_id uuid, created_record boolean DEFAULT false,
        matched_by uuid, matched_at timestamptz, note text,
        account_label text DEFAULT 'FNB', line_hash text, import_batch uuid, imported_by uuid
      );
      CREATE TABLE public.expenses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, expense_date date, supplier_name text,
        category text, description text, amount_incl numeric, vat_claimable boolean, reference text, source text, source_id uuid, created_by uuid, status text DEFAULT 'active'
      );
      CREATE UNIQUE INDEX expenses_source_uidx ON public.expenses(source, source_id) WHERE source_id IS NOT NULL;
      CREATE TABLE public.supplier_bills (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, supplier_name text, bill_number text,
        amount_incl numeric, amount_paid numeric DEFAULT 0, status text DEFAULT 'unpaid'
      );
      CREATE TABLE public.supplier_bill_payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bill_id uuid, company_id uuid, amount numeric, paid_date date,
        method text, reference text, bank_line_id uuid, created_by uuid
      );
      INSERT INTO public.company_profiles VALUES
        ('${CT}', '63226563591'),
        ('${IND}', '62326769075');
      INSERT INTO public.cf_bank_accounts (company_id, account_ref) VALUES ('${CT}', '…563591');
      INSERT INTO public.invoices (id, company_id, invoice_number, customer_id, customer_name, status, grand_total, tax_rate, line_items, issue_date, due_date)
      VALUES
        ('${INV_32}', '${CT}', '0010032', '${CUST}', 'Walter Warner', 'paid', 28427.82, 15, '[]'::jsonb, DATE '2026-12-10', DATE '2026-12-10'),
        ('${INV_36}', '${CT}', '0010036', '${CUST}', 'Walter Warner', 'paid', 11282.79, 15, '${JSON.stringify(INV_36_LINES).replace(/'/g, "''")}'::jsonb, DATE '2026-12-18', DATE '2026-12-18'),
        ('${IND_INV}', '${IND}', '0010032', '${IND_CUST}', 'Walter Warner', 'paid', 28427.82, 15, '[]'::jsonb, DATE '2026-12-10', DATE '2026-12-10'),
        ('${IND_NEXT}', '${IND}', '0010036', '${IND_CUST}', 'Walter Warner', 'paid', 11282.79, 15, '${JSON.stringify(INV_36_LINES).replace(/'/g, "''")}'::jsonb, DATE '2026-12-18', DATE '2026-12-18');
      INSERT INTO public.payments (id, invoice_id, amount, method, reference, payment_date, gateway, status, company_id)
      VALUES
        ('${PAY_DEP}', '${INV_32}', 20000.00, 'eft', 'Walter Warner deposit', DATE '2026-12-10', 'manual', 'paid', '${CT}'),
        ('${PAY_FINAL}', '${INV_32}', 8427.82, 'eft', 'WALTER WARNER final payment – R72.18 overpaid, credit for next installation', DATE '2026-12-11', 'manual', 'paid', '${CT}'),
        ('${PAY_NEXT}', '${INV_36}', 11282.79, 'eft', NULL, DATE '2026-12-19', 'manual', 'paid', '${CT}'),
        ('${IND_PAY}', '${IND_INV}', 8427.82, 'eft', 'Ind CC same amounts', DATE '2026-12-11', 'manual', 'paid', '${IND}');
      INSERT INTO public.bank_lines (id, company_id, amount, description, reference, txn_date, status, line_hash, import_batch, imported_by)
      VALUES
        ('${LINE}', '${CT}', 8500.00, 'FNB :-) R8500.00 paid to Current a/c..563591 @ Eft. Ref.Walter Warner. 13Dec 00:00', 'Walter Warner', DATE '2026-12-13', 'new', 'walter-8500', gen_random_uuid(), '${BOT}');
    `);
    await db.exec(readFileSync("supabase/migrations/20261220213000_bank_split_sent_invoice_payment.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220220000_fnb_alert_ingest.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220233000_bank_allocate_existing_payment.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220240000_bank_allocate_payment_plus_credit.sql", "utf8"));
  });

  it("reads the production credit as R72.18 incl VAT, not the rounded excl-plus-VAT figure", async () => {
    const items = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.invoice_items WHERE invoice_id = '${INV_36}'`);
    expect(items.rows[0].n).toBe("0");
    const stored = await db.query<{ line_items: any }>(`SELECT line_items FROM public.invoices WHERE id = '${INV_36}'`);
    const credit = (stored.rows[0].line_items as any[]).find((row) => Number(row.amount) < 0);
    expect(credit.amount).toBe(-62.77);
    expect(credit.vat_rate).toBe(15);
    expect(credit.vat_amount ?? null).toBeNull();
    expect(credit.line_name).toBe("Credit: overpayment on invoice 0010032");
    expect(credit.description).toBe("Credit of R 72.18 incl VAT held on account from the overpayment on invoice 0010032, applied to this installation (R 62.77 excl VAT).");
    const incl = await db.query<{ incl: string; rounded: string }>(`
      SELECT public._bank_credit_incl(-62.77, 15, NULL, '${CREDIT_LINE.line_name} ${CREDIT_LINE.description}')::text AS incl,
             round(62.77 * 1.15, 2)::text AS rounded`);
    expect(incl.rows[0].rounded).toBe("72.19");
    expect(incl.rows[0].incl).toBe("72.18");
  });

  it("links the Walter Warner R8500 receipt to the R8427.82 payment and the R72.18 credit, without inserting a payment", async () => {
    const beforePays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE company_id = '${CT}' AND status = 'paid'`);
    const before32 = await db.query<{ grand_total: string }>(`SELECT grand_total FROM public.invoices WHERE id = '${INV_32}'`);
    const before36 = await db.query<{ grand_total: string }>(`SELECT grand_total FROM public.invoices WHERE id = '${INV_36}'`);

    const got = await db.query<{ allocate_bank_line_if_clear: any }>(`SELECT public.allocate_bank_line_if_clear('${LINE}')`);
    expect(got.rows[0].allocate_bank_line_if_clear.allocated).toBe(true);
    expect(got.rows[0].allocate_bank_line_if_clear.kind).toBe("payment");
    expect(got.rows[0].allocate_bank_line_if_clear.target).toBe(PAY_FINAL);
    expect(got.rows[0].allocate_bank_line_if_clear.credit_invoice_id).toBe(INV_36);

    const line = await db.query<{
      status: string; matched_payment_id: string; created_record: boolean; allocated_amount: string;
      matched_credit_invoice_id: string; matched_credit_amount: string; note: string;
    }>(`SELECT status, matched_payment_id, created_record, allocated_amount, matched_credit_invoice_id, matched_credit_amount, note
          FROM public.bank_lines WHERE id = '${LINE}'`);
    expect(line.rows[0].status).toBe("matched");
    expect(line.rows[0].matched_payment_id).toBe(PAY_FINAL);
    expect(line.rows[0].created_record).toBe(false);
    expect(Number(line.rows[0].allocated_amount)).toBeCloseTo(8500, 2);
    expect(line.rows[0].matched_credit_invoice_id).toBe(INV_36);
    expect(Number(line.rows[0].matched_credit_amount)).toBe(72.18);
    expect(line.rows[0].note).toBe("Linked to payment of R8427.82 on invoice 0010032, plus credit of R72.18 on invoice 0010036.");
    expect(line.rows[0].note).not.toMatch(/72\.19/);

    const linked = await db.query<{ bank_line_id: string }>(`SELECT bank_line_id FROM public.payments WHERE id = '${PAY_FINAL}'`);
    expect(linked.rows[0].bank_line_id).toBe(LINE);
    const afterPays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE company_id = '${CT}' AND status = 'paid'`);
    expect(afterPays.rows[0].n).toBe(beforePays.rows[0].n);
    const after32 = await db.query<{ grand_total: string }>(`SELECT grand_total FROM public.invoices WHERE id = '${INV_32}'`);
    const after36 = await db.query<{ grand_total: string }>(`SELECT grand_total FROM public.invoices WHERE id = '${INV_36}'`);
    expect(after32.rows[0].grand_total).toBe(before32.rows[0].grand_total);
    expect(after36.rows[0].grand_total).toBe(before36.rows[0].grand_total);

    const indPay = await db.query<{ bank_line_id: string | null }>(`SELECT bank_line_id FROM public.payments WHERE id = '${IND_PAY}'`);
    expect(indPay.rows[0].bank_line_id).toBeNull();
  });

  it("re-running allocation does not link twice or insert a payment", async () => {
    const again = await db.query<{ allocate_bank_line_if_clear: any }>(`SELECT public.allocate_bank_line_if_clear('${LINE}')`);
    expect(again.rows[0].allocate_bank_line_if_clear.allocated).toBe(false);
    const tick = await db.query<{ bank_allocate_tick: any }>(`SELECT public.bank_allocate_tick('${CT}')`);
    expect(tick.rows[0].bank_allocate_tick).toBeTruthy();
    const confirm = await db.query<{ confirm_bank_line: any }>(`
      SELECT public.confirm_bank_line('${LINE}', 'payment', '${PAY_FINAL}', NULL, true, 'again', NULL)`);
    expect(confirm.rows[0].confirm_bank_line.already).toBe(true);
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${INV_32}' AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("2");
    const lines = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.bank_lines WHERE matched_payment_id = '${PAY_FINAL}'`);
    expect(lines.rows[0].n).toBe("1");
  });

  it("leaves the receipt unmatched when two payment-plus-credit pairs fit", async () => {
    await db.exec(`
      INSERT INTO public.invoices (id, company_id, invoice_number, customer_id, customer_name, status, grand_total, tax_rate, line_items, issue_date, due_date)
      VALUES
        ('${TWIN_INV}', '${CT}', '0010090', '${CUST}', 'Twin credit client', 'paid', 200.00, 15, '[]'::jsonb, DATE '2026-12-10', DATE '2026-12-10'),
        ('${TWIN_NEXT}', '${CT}', '0010091', '${CUST}', 'Twin credit client', 'paid', 50.00, 15,
          '[{"line_name":"Credit: overpayment on invoice 0010090","description":"Credit of R 10.00 incl VAT from the overpayment on invoice 0010090","amount":-8.70,"vat_rate":15}]'::jsonb,
          DATE '2026-12-18', DATE '2026-12-18'),
        ('14141414-1414-4141-8141-141414141414', '${CT}', '0010092', '${CUST}', 'Twin credit client', 'paid', 200.00, 15, '[]'::jsonb, DATE '2026-12-10', DATE '2026-12-10'),
        ('15151515-1515-4151-8151-151515151515', '${CT}', '0010093', '${CUST}', 'Twin credit client', 'paid', 50.00, 15,
          '[{"line_name":"Credit: overpayment on invoice 0010092","description":"Credit of R 10.00 incl VAT from the overpayment on invoice 0010092","amount":-8.70,"vat_rate":15}]'::jsonb,
          DATE '2026-12-18', DATE '2026-12-18');
      INSERT INTO public.payments (id, invoice_id, amount, method, reference, payment_date, gateway, status, company_id)
      VALUES
        ('${TWIN_PAY}', '${TWIN_INV}', 90.00, 'eft', 'Twin overpay', DATE '2026-12-11', 'manual', 'paid', '${CT}'),
        ('16161616-1616-4161-8161-161616161616', '14141414-1414-4141-8141-141414141414', 90.00, 'eft', 'Twin overpay 2', DATE '2026-12-11', 'manual', 'paid', '${CT}');
      INSERT INTO public.bank_lines (id, company_id, amount, description, reference, txn_date, status, line_hash, import_batch, imported_by)
      VALUES ('${TWIN_LINE}', '${CT}', 100.00, 'Twin credit receipt', 'Twin', DATE '2026-12-13', 'new', 'twin-100', gen_random_uuid(), '${BOT}');
    `);
    const got = await db.query<{ allocate_bank_line_if_clear: any }>(`SELECT public.allocate_bank_line_if_clear('${TWIN_LINE}')`);
    expect(got.rows[0].allocate_bank_line_if_clear.allocated).toBe(false);
    const line = await db.query<{ status: string; unmatched_reason: string }>(`
      SELECT status, unmatched_reason FROM public.bank_lines WHERE id = '${TWIN_LINE}'`);
    expect(line.rows[0].status).toBe("new");
    expect(line.rows[0].unmatched_reason).toMatch(/more than one recorded payment plus an overpayment credit/i);
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE amount = 90 AND status = 'paid' AND company_id = '${CT}'`);
    expect(pays.rows[0].n).toBe("2");
  });
});
