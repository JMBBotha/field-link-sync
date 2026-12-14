import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import { resolve } from "path";

// Accept the quote when its invoice is paid (Johan 14 Dec 2026). Runs the applied SQL together with the
// bell auto-close SQL (#300) on a small stub schema, with stand-ins for recalc_invoice_status and
// create_deposit_invoice_for_quote that behave like the live ones.
const root = resolve(__dirname, "../..");
const stub = `
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.me(uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT uid FROM auth.me LIMIT 1';
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TYPE public.lead_status AS ENUM ('new','classified','accepted','completed','lost','cancelled','resolved_before_visit');
CREATE TABLE public.customers (id uuid PRIMARY KEY, name text, email text, company_id uuid);
CREATE TABLE public.leads (id uuid PRIMARY KEY, customer_id uuid, customer_name text, email text, company_id uuid, status text DEFAULT 'pending',
  lead_status public.lead_status DEFAULT 'new', closed_at timestamptz, dismissed_at timestamptz, archived_at timestamptz, deleted_at timestamptz,
  merged_into_id uuid, converted_at timestamptz, completed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.quotes (id uuid PRIMARY KEY, customer_id uuid, lead_id uuid, status text DEFAULT 'sent', followup_state text,
  accepted_at timestamptz, accepted_by text, archived_at timestamptz, is_variation boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, lead_id uuid, quote_id uuid, status text DEFAULT 'draft',
  grand_total numeric DEFAULT 100, project_house_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid, amount numeric, status text DEFAULT 'paid');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, lead_id uuid, quote_id uuid, status text DEFAULT 'scheduled', created_at timestamptz DEFAULT now());
CREATE TABLE public.product_media (id uuid PRIMARY KEY, status text DEFAULT 'draft');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, body text,
  read boolean DEFAULT false, related_id uuid, created_at timestamptz DEFAULT now(), metadata jsonb DEFAULT '{}');
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.accept_log (quote_id uuid, at timestamptz DEFAULT now());

-- stand-in for the live recalc_invoice_status (payments -> invoices.status, status is in the SET list)
CREATE FUNCTION public.recalc_invoice_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_id uuid := COALESCE(NEW.invoice_id, OLD.invoice_id); v_total numeric; v_paid numeric;
BEGIN
  SELECT grand_total INTO v_total FROM invoices WHERE id = v_id;
  SELECT COALESCE(SUM(amount),0) INTO v_paid FROM payments WHERE invoice_id = v_id AND status IN ('paid','succeeded','completed');
  UPDATE invoices SET status = CASE WHEN v_paid + 0.005 >= v_total AND v_total > 0 THEN 'paid' WHEN v_paid > 0 THEN 'partially_paid'
    WHEN status IN ('paid','partially_paid') THEN 'sent' ELSE status END WHERE id = v_id;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER trg_recalc AFTER INSERT OR UPDATE OR DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.recalc_invoice_status();

-- stand-in for create_deposit_invoice_for_quote: same guard, same "live invoice exists = done"
CREATE FUNCTION public.create_deposit_invoice_for_quote(p_quote_id uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  IF COALESCE(current_setting('app.public_quote_accept', true), '') IS DISTINCT FROM p_quote_id::text THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT id INTO v FROM invoices WHERE quote_id = p_quote_id AND COALESCE(status,'') NOT IN ('void','cancelled') ORDER BY created_at LIMIT 1;
  IF v IS NOT NULL THEN RETURN v; END IF;
  INSERT INTO invoices(quote_id) VALUES (p_quote_id) RETURNING id INTO v; RETURN v;
END $$;
CREATE FUNCTION public.on_quote_accepted_fn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM 'accepted' AND NEW.status = 'accepted' THEN
    PERFORM public.create_deposit_invoice_for_quote(NEW.id); INSERT INTO accept_log(quote_id) VALUES (NEW.id);
  END IF; RETURN NEW; END $$;
CREATE TRIGGER on_quote_accepted AFTER UPDATE ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.on_quote_accepted_fn();
`;

const U = "00000000-0000-0000-0000-00000000000a";
const C = "00000000-0000-0000-0000-0000000000c1";
const id = (n: number) => "00000000-0000-0000-0000-0000000001" + String(n).padStart(2, "0");

describe("accept quote when its invoice is paid", () => {
  const db = new PGlite();
  const q = async (sql: string) => (await db.query(sql)).rows as Record<string, any>[];
  const quote = async (n: number) => (await q("select status, accepted_at, accepted_by from quotes where id = '" + id(n) + "'"))[0];
  const invCount = async (n: number) => (await q("select count(*)::int c from invoices where quote_id = '" + id(n) + "'"))[0].c as number;
  const mk = async (n: number, status: string, extra = "") => {
    await db.exec("insert into quotes(id,customer_id,status" + (extra ? "," + extra.split("=")[0] : "") + ") values ('" + id(n) + "','" + C + "','" + status + "'" + (extra ? "," + extra.split("=")[1] : "") + ")");
    await db.exec("insert into invoices(id,quote_id,status,grand_total) values ('" + id(n + 50) + "','" + id(n) + "','draft',1000)");
  };
  const pay = (n: number, amount: number, status = "paid") =>
    db.exec("insert into payments(invoice_id,amount,status) values ('" + id(n + 50) + "'," + amount + ",'" + status + "')");

  beforeAll(async () => {
    await db.exec(stub);
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214070000_notification_resolve_applied.sql"), "utf8"));
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214080000_accept_quote_on_payment_applied.sql"), "utf8"));
    await db.exec("insert into customers values ('" + C + "','Johan Peyper','johann@peyper.co.za','00000000-0000-0000-0000-000000000001')");
  });

  it("a deposit (part payment) accepts a sent quote, and the bell for it closes (Peyper case)", async () => {
    await mk(1, "sent");
    const bell = (await q("insert into notifications(user_id,type,title,related_id,metadata) values ('" + U + "','sales_nudge','Quote follow-up call','" + id(1) + "','{\"entity\":\"quote\"}') returning id"))[0].id;
    expect((await quote(1)).status).toBe("sent");
    await pay(1, 700);
    const row = await quote(1);
    expect(row.status).toBe("accepted");
    expect(row.accepted_at).not.toBeNull();
    expect(row.accepted_by).toBe("Payment received");
    expect((await q("select resolution from notifications where id = '" + bell + "'"))[0].resolution).toBe("auto");
  });

  it("accepting runs the normal side effects once and does not create a second invoice", async () => {
    expect(await invCount(1)).toBe(1);
    expect((await q("select count(*)::int c from accept_log where quote_id = '" + id(1) + "'"))[0].c).toBe(1);
    await pay(1, 300); // balance paid later: nothing more happens
    expect(await invCount(1)).toBe(1);
    expect((await q("select count(*)::int c from accept_log where quote_id = '" + id(1) + "'"))[0].c).toBe(1);
    expect((await q("select status from invoices where id = '" + id(51) + "'"))[0].status).toBe("paid");
  });

  it("a full payment accepts a draft or viewed quote", async () => {
    await mk(2, "draft"); await mk(3, "viewed");
    await pay(2, 1000); await pay(3, 1000);
    expect((await quote(2)).status).toBe("accepted");
    expect((await quote(3)).status).toBe("accepted");
  });

  it("marking the invoice paid directly (no payment row) also accepts", async () => {
    await mk(4, "sent");
    await db.exec("update invoices set status = 'paid' where id = '" + id(54) + "'");
    expect((await quote(4)).status).toBe("accepted");
  });

  it("linking an already paid invoice to a quote accepts it", async () => {
    await db.exec("insert into quotes(id,customer_id,status) values ('" + id(5) + "','" + C + "','sent')");
    await db.exec("insert into invoices(id,quote_id,status) values ('" + id(55) + "',null,'paid')");
    expect((await quote(5)).status).toBe("sent");
    await db.exec("update invoices set quote_id = '" + id(5) + "' where id = '" + id(55) + "'");
    expect((await quote(5)).status).toBe("accepted");
  });

  it("never changes declined, option_not_chosen, archived, variation or already-accepted quotes", async () => {
    await mk(6, "declined"); await mk(7, "option_not_chosen");
    await mk(8, "sent", "archived_at=now()"); await mk(9, "sent", "is_variation=true");
    await mk(10, "accepted", "accepted_at='2026-01-01 10:00:00+00'");
    for (const n of [6, 7, 8, 9, 10]) await pay(n, 1000);
    expect((await quote(6)).status).toBe("declined");
    expect((await quote(7)).status).toBe("option_not_chosen");
    expect((await quote(8)).status).toBe("sent");
    expect((await quote(9)).status).toBe("sent");
    const done = await quote(10);
    expect(done.status).toBe("accepted");
    expect(new Date(done.accepted_at).toISOString()).toBe("2026-01-01T10:00:00.000Z"); // accepted_at untouched
    for (const n of [6, 7, 8, 9, 10]) expect(await invCount(n)).toBe(1);
  });

  it("an unpaid, pending or void invoice does not accept the quote", async () => {
    await mk(11, "sent"); await mk(12, "sent"); await mk(13, "sent");
    await pay(11, 500, "pending");
    await db.exec("update invoices set status = 'sent' where id = '" + id(62) + "'");
    await db.exec("update invoices set status = 'void' where id = '" + id(63) + "'");
    for (const n of [11, 12, 13]) expect((await quote(n)).status).toBe("sent");
  });

  it("an invoice with no quote is left alone", async () => {
    await db.exec("insert into invoices(id,status) values ('" + id(70) + "','draft')");
    await db.exec("insert into payments(invoice_id,amount) values ('" + id(70) + "',100)");
    expect((await q("select status from invoices where id = '" + id(70) + "'"))[0].status).toBe("paid");
  });

  it("a failure while accepting never blocks recording the payment", async () => {
    await mk(14, "sent");
    await db.exec("create function public.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$");
    await db.exec("create trigger zz_boom before update on public.quotes for each row execute function public.boom()");
    await pay(14, 1000);
    await db.exec("drop trigger zz_boom on public.quotes");
    expect((await q("select status from invoices where id = '" + id(64) + "'"))[0].status).toBe("paid");
    expect((await quote(14)).status).toBe("sent");
  });

  it("the trigger function is not callable by app users", async () => {
    const r = await q("select has_function_privilege('authenticated', 'public.accept_quote_on_invoice_payment()', 'execute') as ok");
    expect(r[0].ok).toBe(false);
  });

  it("the backfill and its rollback run cleanly on the stub", async () => {
    const ids = ["990847b6-5a7b-4454-ad39-39f1400c90fe", "a69303f7-7380-4bd2-bd66-ad76e6a88c7d", "bf8a48f6-324c-455c-9d2b-3f84de62f51a"];
    await db.exec("insert into quotes(id,customer_id,status) values ('" + ids[0] + "','" + C + "','viewed'),('" + ids[1] + "','" + C + "','sent'),('" + ids[2] + "','" + C + "','sent')");
    for (const i of ids) await db.exec("insert into invoices(quote_id,status) values ('" + i + "','paid')");
    await db.exec("alter table public.quotes add column if not exists locked_at timestamptz, add column if not exists locked_by uuid, add column if not exists locked_reason text");
    await db.exec("create table if not exists public.quote_lock_events (quote_id uuid, reason text, created_at timestamptz default now())");
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214080000_accept_quote_on_payment_backfill_applied.sql"), "utf8"));
    expect((await q("select count(*)::int c from quotes where id = any('{" + ids.join(",") + "}') and status = 'accepted'"))[0].c).toBe(3);
    expect((await q("select count(*)::int c from invoices where quote_id = any('{" + ids.join(",") + "}')"))[0].c).toBe(3); // no new invoices
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214080000_accept_quote_on_payment_backfill_rollback.sql"), "utf8"));
    expect((await q("select status from quotes where id = '" + ids[0] + "'"))[0].status).toBe("viewed");
    expect((await q("select status from quotes where id = '" + ids[2] + "'"))[0].status).toBe("sent");
  });

  it("the rollback removes the trigger and function", async () => {
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214080000_accept_quote_on_payment_rollback.sql"), "utf8"));
    expect((await q("select count(*)::int c from pg_trigger where tgname = 'trg_accept_quote_on_invoice_payment'"))[0].c).toBe(0);
    expect((await q("select count(*)::int c from pg_proc where proname = 'accept_quote_on_invoice_payment'"))[0].c).toBe(0);
  });
});
