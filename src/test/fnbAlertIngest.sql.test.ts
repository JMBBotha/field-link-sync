import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const IND = "7b0a1ac1-de4c-57c2-9274-49afe4344719";
const BOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DRAFT = "c313ea6b-83e7-4471-a59b-ff69a101ed68";
const UNIQUE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const IND_INV = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const EXP = "ffffffff-ffff-4fff-8fff-ffffffffffff";

describe("FNB alert ingest stores the alert and allocates a clear match at once", () => {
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
      CREATE FUNCTION public._acct_office_check(uuid) RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
          IF auth.uid() IS NULL THEN RAISE EXCEPTION 'office check needs a user'; END IF;
        END $$;
      CREATE FUNCTION public._bot_audit(uuid, text, text, uuid, jsonb, jsonb) RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
      CREATE FUNCTION public.invoice_amount_credited(uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT 0::numeric $$;
      CREATE FUNCTION public._bank_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(coalesce(t,''), '[^a-z0-9]', '', 'g')) $$;
      CREATE TABLE public.email_outbox (invoice_id uuid);
      CREATE FUNCTION public.notify_document_sent() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF COALESCE(current_setting('app.invoice_skip_email', true), '') = 'on' THEN RETURN NEW; END IF;
          INSERT INTO public.email_outbox VALUES (NEW.id);
          RETURN NEW;
        END $$;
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
      CREATE TRIGGER trg_invoices_sent_email AFTER UPDATE ON public.invoices
        FOR EACH ROW WHEN (NEW.status = 'sent' AND (OLD.status IS NULL OR OLD.status = 'draft'))
        EXECUTE FUNCTION public.notify_document_sent();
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
        id uuid PRIMARY KEY, company_id uuid, expense_date date, supplier_name text,
        category text, description text, amount_incl numeric, vat_claimable boolean, reference text, source text, source_id uuid, created_by uuid, status text DEFAULT 'active'
      );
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
        ('${DRAFT}', '${CT}', '0010099', 'Unique Draft Client', 'draft', 2500.00, DATE '2026-12-09', DATE '2026-12-16'),
        ('${UNIQUE}', '${CT}', '0010100', 'Cape Combined', 'sent', 11920.66, DATE '2026-12-09', DATE '2026-12-16'),
        ('${IND_INV}', '${IND}', '0001999', 'Ind CC Client', 'sent', 2500.00, DATE '2026-12-09', DATE '2026-12-16');
      INSERT INTO public.expenses (id, company_id, expense_date, supplier_name, category, description, amount_incl, status)
      VALUES ('${EXP}', '${CT}', DATE '2026-12-02', 'Smartapp', 'other', 'Smartapp spend', 900.00, 'active');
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

  it("parses a credit and a debit from the FNB alert subject", async () => {
    const credit = await db.query<{ parse_fnb_alert_email: any }>(`
      SELECT public.parse_fnb_alert_email(
        'FNB :-) R190518.06 paid to Current a/c..563591 @ Eft. Ref.Investecpbcape Estat.  2Dec 00:00',
        ''
      )`);
    expect(credit.rows[0].parse_fnb_alert_email.ok).toBe(true);
    expect(Number(credit.rows[0].parse_fnb_alert_email.amount)).toBeCloseTo(190518.06, 2);
    expect(credit.rows[0].parse_fnb_alert_email.account_ref).toBe("563591");

    const debit = await db.query<{ parse_fnb_alert_email: any }>(`
      SELECT public.parse_fnb_alert_email(
        'FNB :-) R900.00 paid from Current a/c..563591 @ Smartapp. Ref.Almari Cloete.  2Dec 15:43',
        ''
      )`);
    expect(debit.rows[0].parse_fnb_alert_email.ok).toBe(true);
    expect(Number(debit.rows[0].parse_fnb_alert_email.amount)).toBeCloseTo(-900, 2);
  });

  it("stores a clear credit, marks the draft sent, books the payment, and does not email the client", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-unique-draft',
        'FNB :-) R2500.00 paid to Current a/c..563591 @ Eft. Ref.UniqueDraft.  10Dec 09:00',
        '',
        TIMESTAMPTZ '2026-12-10 09:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(true);
    const inv = await db.query<{ status: string }>(`SELECT status FROM public.invoices WHERE id = '${DRAFT}'`);
    expect(inv.rows[0].status).toBe("sent");
    const paid = await db.query<{ amount: string }>(`SELECT amount FROM public.payments WHERE invoice_id = '${DRAFT}' AND status = 'paid'`);
    expect(Number(paid.rows[0].amount)).toBeCloseTo(2500, 2);
    const mail = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.email_outbox WHERE invoice_id = '${DRAFT}'`);
    expect(mail.rows[0].n).toBe("0");
  });

  it("leaves a combined receipt unmatched with a reason, and does not book Massair Ind CC", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-combined',
        'FNB :-) R190518.06 paid to Current a/c..563591 @ Eft. Ref.Investecpbcape Estat.  2Dec 00:00',
        '',
        TIMESTAMPTZ '2026-12-02 00:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(false);
    const line = await db.query<{ status: string; unmatched_reason: string; company_id: string }>(`
      SELECT status, unmatched_reason, company_id FROM public.bank_lines
       WHERE id = '${got.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(line.rows[0].status).toBe("new");
    expect(line.rows[0].company_id).toBe(CT);
    expect(line.rows[0].unmatched_reason).toMatch(/unallocated|more than one|No invoice/i);
    const indPaid = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.payments WHERE invoice_id = '${IND_INV}'`);
    expect(indPaid.rows[0].n).toBe("0");
  });

  it("matches a clear spend to the unique expense, and keeps an unmatched spend visible with a reason", async () => {
    const matched = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-spend-900',
        'FNB :-) R900.00 paid from Current a/c..563591 @ Smartapp. Ref.Almari Cloete.  2Dec 15:43',
        '',
        TIMESTAMPTZ '2026-12-02 15:43:00+02'
      )`);
    expect(matched.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(true);
    const line = await db.query<{ status: string; matched_expense_id: string }>(`
      SELECT status, matched_expense_id FROM public.bank_lines
       WHERE id = '${matched.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(line.rows[0].status).toBe("matched");
    expect(line.rows[0].matched_expense_id).toBe(EXP);

    const unmatched = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-spend-77',
        'FNB :-) R77.00 paid from Current a/c..563591 @ UnknownShop. Ref.Nobody.  2Dec 16:00',
        '',
        TIMESTAMPTZ '2026-12-02 16:00:00+02'
      )`);
    expect(unmatched.rows[0].ingest_fnb_alert_email.allocation.allocated).toBe(false);
    const left = await db.query<{ status: string; unmatched_reason: string }>(`
      SELECT status, unmatched_reason FROM public.bank_lines
       WHERE id = '${unmatched.rows[0].ingest_fnb_alert_email.bank_line_id}'`);
    expect(left.rows[0].status).toBe("new");
    expect(left.rows[0].unmatched_reason).toMatch(/No expense|supplier bill/i);
  });

  it("keeps an alert whose account does not belong to one company on the review list", async () => {
    const got = await db.query<{ ingest_fnb_alert_email: any }>(`
      SELECT public.ingest_fnb_alert_email(
        'gmail-unknown-account',
        'FNB :-) R10.00 paid to Current a/c..000000 @ Eft. Ref.Nobody.  2Dec 00:00',
        '',
        TIMESTAMPTZ '2026-12-02 00:00:00+02'
      )`);
    expect(got.rows[0].ingest_fnb_alert_email.ok).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.kept_for_review).toBe(true);
    expect(got.rows[0].ingest_fnb_alert_email.reason).toMatch(/Massair CT and Massair Ind CC stay separate/);
    const review = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.fnb_alert_review WHERE alert_key = 'gmail-unknown-account'`);
    expect(review.rows[0].n).toBe("1");
    const lines = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.bank_lines WHERE description LIKE '%a/c..000000%'`);
    expect(lines.rows[0].n).toBe("0");
  });
});
