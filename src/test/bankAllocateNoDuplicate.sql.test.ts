import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const IND = "7b0a1ac1-de4c-57c2-9274-49afe4344719";
const BOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PAID_INV = "11111111-1111-4111-8111-111111111111";
const HAND_PAY = "22222222-2222-4222-8222-222222222222";
const IND_INV = "33333333-3333-4333-8333-333333333333";
const IND_PAY = "44444444-4444-4444-8444-444444444444";
const OPEN_INV = "55555555-5555-4555-8555-555555555555";
const TWIN_A = "66666666-6666-4666-8666-666666666666";
const TWIN_B = "77777777-7777-4777-8777-777777777777";
const TWIN_PAY_A = "88888888-8888-4888-8888-888888888888";
const TWIN_PAY_B = "99999999-9999-4999-8999-999999999999";

describe("bank allocation links an existing payment and does not create duplicates", () => {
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
      INSERT INTO public.invoices (id, company_id, invoice_number, customer_name, status, grand_total, issue_date, due_date)
      VALUES
        ('${PAID_INV}', '${CT}', '0010200', 'Hand booked client', 'paid', 1500.00, DATE '2026-12-01', DATE '2026-12-08'),
        ('${IND_INV}', '${IND}', '0002200', 'Ind CC client', 'paid', 1500.00, DATE '2026-12-01', DATE '2026-12-08'),
        ('${OPEN_INV}', '${CT}', '0010201', 'Open invoice client', 'sent', 800.00, DATE '2026-12-01', DATE '2026-12-08'),
        ('${TWIN_A}', '${CT}', '0010202', 'Twin A', 'paid', 420.00, DATE '2026-12-01', DATE '2026-12-08'),
        ('${TWIN_B}', '${CT}', '0010203', 'Twin B', 'paid', 420.00, DATE '2026-12-01', DATE '2026-12-08');
      INSERT INTO public.payments (id, invoice_id, amount, method, reference, payment_date, gateway, status, company_id)
      VALUES
        ('${HAND_PAY}', '${PAID_INV}', 1500.00, 'eft', 'Hand booked', DATE '2026-12-03', 'manual', 'paid', '${CT}'),
        ('${IND_PAY}', '${IND_INV}', 1500.00, 'eft', 'Ind hand booked', DATE '2026-12-03', 'manual', 'paid', '${IND}'),
        ('${TWIN_PAY_A}', '${TWIN_A}', 420.00, 'eft', 'Twin A', DATE '2026-12-04', 'manual', 'paid', '${CT}'),
        ('${TWIN_PAY_B}', '${TWIN_B}', 420.00, 'eft', 'Twin B', DATE '2026-12-04', 'manual', 'paid', '${CT}');
    `);
    await db.exec(readFileSync("supabase/migrations/20261220213000_bank_split_sent_invoice_payment.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220220000_fnb_alert_ingest.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220233000_bank_allocate_existing_payment.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261220240000_bank_allocate_payment_plus_credit.sql", "utf8"));
    await db.exec(`
      CREATE FUNCTION public.caller_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '${CT}'::uuid $$;
      CREATE FUNCTION public._acct_is_office(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public._bank_caller_ok(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    `);
    await db.exec(readFileSync("supabase/migrations/20270102094500_fnb_alert_year_from_received.sql", "utf8"));
  });

  it("parses an ATM withdrawn alert as money out", async () => {
    const got = await db.query<{ parse_fnb_alert_email: any }>(`
      SELECT public.parse_fnb_alert_email(
        'FNB :-) R500.00 withdrawn from Current a/c..563591 @ ATM. Ref.Cash.  3Dec 12:00',
        ''
      )`);
    expect(got.rows[0].parse_fnb_alert_email.ok).toBe(true);
    expect(Number(got.rows[0].parse_fnb_alert_email.amount)).toBeCloseTo(-500, 2);
    expect(got.rows[0].parse_fnb_alert_email.account_ref).toBe("563591");
  });

  it("keeps an unreadable alert on the review list and does not store it twice", async () => {
    const first = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-unreadable',
        'FNB :-) balance notice for a/c..563591',
        'No movement amount in this mail',
        TIMESTAMPTZ '2026-12-03 08:00:00+02'
      )`);
    expect(first.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    expect(first.rows[0].ingest_fnb_alert_email.kept_for_review).toBe(true);
    const second = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-unreadable',
        'FNB :-) balance notice for a/c..563591',
        'No movement amount in this mail',
        TIMESTAMPTZ '2026-12-03 08:00:00+02'
      )`);
    expect(second.rows[0].ingest_fnb_alert_email.kept_for_review).toBe(true);
    const review = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.fnb_alert_review WHERE alert_key = 'gmail-unreadable'`);
    expect(review.rows[0].n).toBe("1");
    const lines = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.bank_lines WHERE description LIKE '%balance notice%'`);
    expect(lines.rows[0].n).toBe("0");
  });

  it("links a receipt to the one payment already recorded and does not insert another", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-hand-1500',
        'FNB :-) R1500.00 paid to Current a/c..563591 @ Eft. Ref.HandBooked.  3Dec 09:00',
        '',
        TIMESTAMPTZ '2026-12-03 09:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.kind).toBe("payment");
    expect(got.rows[0].ingest_fnb_alert_email.allocation.target).toBe(HAND_PAY);
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${PAID_INV}' AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("1");
    const line = await db.query<{ status: string; matched_payment_id: string; created_record: boolean }>(`
      SELECT status, matched_payment_id, created_record FROM public.bank_lines
       WHERE id = '${got.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(line.rows[0].status).toBe("matched");
    expect(line.rows[0].matched_payment_id).toBe(HAND_PAY);
    expect(line.rows[0].created_record).toBe(false);
    const linked = await db.query<{ bank_line_id: string }>(`SELECT bank_line_id FROM public.payments WHERE id = '${HAND_PAY}'`);
    expect(linked.rows[0].bank_line_id).toBe(got.rows[0].ingest_fnb_alert_email.bank_line_id);
    const indPays = await db.query<{ n: string; bank_line_id: string | null }>(`
      SELECT count(*)::text AS n, max(bank_line_id::text) AS bank_line_id FROM public.payments WHERE id = '${IND_PAY}'`);
    expect(indPays.rows[0].n).toBe("1");
    expect(indPays.rows[0].bank_line_id).toBeNull();
  });

  it("re-reading the same FNB alert does not store a second bank line or payment", async () => {
    const again = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-hand-1500',
        'FNB :-) R1500.00 paid to Current a/c..563591 @ Eft. Ref.HandBooked.  3Dec 09:00',
        '',
        TIMESTAMPTZ '2026-12-03 09:00:00+02'
      )`);
    expect(again.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    const moves = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.fnb_alert_movements WHERE alert_key = 'gmail-hand-1500'`);
    expect(moves.rows[0].n).toBe("1");
    const lines = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.bank_lines WHERE reference = 'HandBooked'`);
    expect(lines.rows[0].n).toBe("1");
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${PAID_INV}' AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("1");
  });

  it("allocating the same receipt twice does not insert a second payment", async () => {
    const line = await db.query<{ id: string }>(`SELECT id FROM public.bank_lines WHERE reference = 'HandBooked'`);
    const again = await db.query<{ allocate_bank_line_if_clear: any }>(`SELECT public.allocate_bank_line_if_clear('${line.rows[0].id}')`);
    expect(again.rows[0].allocate_bank_line_if_clear.allocated).toBe(false);
    const confirm = await db.query<{ confirm_bank_line: any }>(`
      SELECT public.confirm_bank_line('${line.rows[0].id}', 'payment', '${HAND_PAY}', NULL, true, 'again', NULL)`);
    expect(confirm.rows[0].confirm_bank_line.already).toBe(true);
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE company_id = '${CT}' AND amount = 1500 AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("1");
  });

  it("does not auto-link when two recorded payments match the same receipt", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-twin-420',
        'FNB :-) R420.00 paid to Current a/c..563591 @ Eft. Ref.Twin.  4Dec 10:00',
        '',
        TIMESTAMPTZ '2026-12-04 10:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(false);
    const line = await db.query<{ status: string; unmatched_reason: string }>(`
      SELECT status, unmatched_reason FROM public.bank_lines
       WHERE id = '${got.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(line.rows[0].status).toBe("new");
    expect(line.rows[0].unmatched_reason).toMatch(/More than one recorded payment/);
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE amount = 420 AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("2");
  });

  it("still books a payment when the receipt matches one open invoice and no recorded payment", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-open-800',
        'FNB :-) R800.00 paid to Current a/c..563591 @ Eft. Ref.OpenInv.  5Dec 11:00',
        '',
        TIMESTAMPTZ '2026-12-05 11:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.kind).toBe("invoice");
    const pays = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${OPEN_INV}' AND status = 'paid'`);
    expect(pays.rows[0].n).toBe("1");
  });

  it("stores an ATM withdrawal as a spend and does not invent a category", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-atm-500',
        'FNB :-) R500.00 withdrawn from Current a/c..563591 @ ATM. Ref.Cash.  3Dec 12:00',
        '',
        TIMESTAMPTZ '2026-12-03 12:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(false);
    const line = await db.query<{ amount: string; status: string }>(`
      SELECT amount, status FROM public.bank_lines WHERE id = '${got.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(Number(line.rows[0].amount)).toBeCloseTo(-500, 2);
    expect(line.rows[0].status).toBe("new");
    const expenses = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.expenses WHERE source_id = '${got.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(expenses.rows[0].n).toBe("0");
  });

  it("recording a spend twice does not create a second expense", async () => {
    const line = await db.query<{ id: string }>(`SELECT bank_line_id AS id FROM public.fnb_alert_movements WHERE alert_key = 'gmail-atm-500'`);
    await db.query(`SELECT public.confirm_bank_line('${line.rows[0].id}', 'new_expense', NULL, 'owner_drawings', false, 'drawings', NULL)`);
    const again = await db.query<{ confirm_bank_line: any }>(`
      SELECT public.confirm_bank_line('${line.rows[0].id}', 'new_expense', NULL, 'owner_drawings', false, 'drawings', NULL)`);
    expect(again.rows[0].confirm_bank_line.already).toBe(true);
    const expenses = await db.query<{ n: string; category: string }>(`
      SELECT count(*)::text AS n, max(category) AS category FROM public.expenses WHERE source_id = '${line.rows[0].id}' AND status = 'active'`);
    expect(expenses.rows[0].n).toBe("1");
    expect(expenses.rows[0].category).toBe("owner_drawings");
  });
});
