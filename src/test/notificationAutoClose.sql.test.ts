import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
import { resolve } from "path";

// Lead notification cleanup (Johan 14 Dec 2026): the applied SQL runs on a small stub schema.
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
  accepted_at timestamptz, archived_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.invoices (id uuid PRIMARY KEY, customer_id uuid, lead_id uuid, quote_id uuid, status text DEFAULT 'draft',
  project_house_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, lead_id uuid, quote_id uuid, status text DEFAULT 'scheduled', created_at timestamptz DEFAULT now());
CREATE TABLE public.product_media (id uuid PRIMARY KEY, status text DEFAULT 'draft');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, body text,
  read boolean DEFAULT false, related_id uuid, created_at timestamptz DEFAULT now(), metadata jsonb DEFAULT '{}');
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
`;

const U = "00000000-0000-0000-0000-00000000000a";
const C = "00000000-0000-0000-0000-0000000000c1"; // Johan Peyper
const Q72 = "00000000-0000-0000-0000-000000000072";
const Q75 = "00000000-0000-0000-0000-000000000075";
const L1 = "00000000-0000-0000-0000-0000000000a1";
const PM = "00000000-0000-0000-0000-0000000000f1";
const CE = "00000000-0000-0000-0000-0000000000ce"; // project client
const QCE = "00000000-0000-0000-0000-0000000000e1";

describe("notification auto-close SQL", () => {
  const db = new PGlite();
  const q = async (sql: string) => (await db.query(sql)).rows as Record<string, any>[];
  const note = async (id: string) => (await q("select resolution, resolution_note, read from notifications where id = '" + id + "'"))[0];
  const bell = async (type: string, related: string, meta = "{}", title = "x") =>
    (await q("insert into notifications(user_id,type,title,related_id,metadata) values ('" + U + "','" + type + "','" + title + "','" + related + "','" + meta + "') returning id"))[0].id as string;

  beforeAll(async () => {
    await db.exec(stub);
    await db.exec(readFileSync(resolve(root, "supabase/manual/20261214070000_notification_resolve_applied.sql"), "utf8"));
    await db.exec("insert into customers values ('" + C + "','Johan Peyper','johann@peyper.co.za','00000000-0000-0000-0000-000000000001')");
    await db.exec("insert into quotes(id,customer_id,created_at) values ('" + Q72 + "','" + C + "', now() - interval '10 days'), ('" + Q75 + "','" + C + "', now() - interval '5 days')");
    await db.exec("insert into product_media values ('" + PM + "','draft')");
    await db.exec("insert into customers values ('" + CE + "','Cape Estates','x@ce.test','00000000-0000-0000-0000-000000000001')");
    await db.exec("insert into quotes(id,customer_id,created_at) values ('" + QCE + "','" + CE + "', now() - interval '3 days')");
  });

  it("quote follow-ups stay open while the quote is only sent", async () => {
    const id = await bell("sales_nudge", Q72, '{"entity":"quote","stage":"followup"}', "Quote follow-up call");
    expect((await note(id)).resolution).toBeNull();
    expect(await q("select public.auto_close_notifications(null) n")).toEqual([{ n: 0 }]);
  });

  it("accepting one quote closes the client's follow-ups on both quotes (Peyper case)", async () => {
    const a = await bell("sales_nudge", Q72, '{"entity":"quote"}', "Quote not opened");
    const b = await bell("sales_nudge", Q75, '{"entity":"quote"}', "Quote follow-up call");
    await db.exec("update quotes set status = 'accepted', accepted_at = now() where id = '" + Q75 + "'");
    expect(await note(b)).toEqual({ resolution: "auto", resolution_note: "Auto-closed: quote accepted", read: true });
    expect((await note(a)).resolution_note).toBe("Auto-closed: client accepted a quote");
  });

  it("a paid invoice wins as the reason", async () => {
    await db.exec("insert into invoices(id,customer_id,quote_id,status) values (gen_random_uuid(),'" + C + "','" + Q75 + "','paid')");
    const late = await bell("sales_nudge", Q75, '{"entity":"quote"}', "Quote stalled");
    expect((await note(late)).resolution_note).toBe("Auto-closed: invoice paid"); // closed when stored
  });

  it("quote sent / accepted news is never closed when it arrives", async () => {
    const news = await bell("quote_status_change", Q75, "{}", "Quote Accepted");
    expect((await note(news)).resolution).toBeNull();
  });

  it("new lead closes once the matching client (exact email, no client link) pays after the lead", async () => {
    await db.exec("insert into leads(id,customer_name,email,company_id) values ('" + L1 + "','Walk-in','JOHANN@peyper.co.za','00000000-0000-0000-0000-000000000001')");
    const id = await bell("new_lead", L1, "{}", "New Lead");
    expect((await note(id)).resolution).toBeNull();
    await db.exec("insert into invoices(id,customer_id,status) values (gen_random_uuid(),'" + C + "','paid')");
    expect((await note(id)).resolution_note).toBe("Auto-closed: client invoice paid");
  });

  it("closing a lead closes its bells; schedule updates wait for the work", async () => {
    const L2 = "00000000-0000-0000-0000-0000000000a2";
    await db.exec("insert into leads(id,customer_name) values ('" + L2 + "','Someone')");
    const nl = await bell("new_lead", L2, "{}", "New Lead");
    const call = await bell("call_logged", "00000000-0000-0000-0000-0000000000b9", '{"lead_id":"' + L2 + '"}', "Call Logged");
    const sched = await bell("job_schedule", L2, "{}", "Job Scheduled");
    await db.exec("insert into jobs(id,lead_id) values (gen_random_uuid(),'" + L2 + "')");
    expect((await note(nl)).resolution_note).toBe("Auto-closed: job booked");
    expect((await note(call)).resolution_note).toBe("Auto-closed: job booked");
    expect((await note(sched)).resolution).toBeNull();
    await db.exec("update jobs set status = 'completed' where lead_id = '" + L2 + "'");
    expect((await note(sched)).resolution_note).toBe("Auto-closed: job completed");
  });

  it("project clients: a house invoice does not close another quote's follow-up", async () => {
    const id = await bell("sales_nudge", QCE, '{"entity":"quote"}', "Quote follow-up call");
    await db.exec("insert into invoices(id,customer_id,status,project_house_id) values (gen_random_uuid(),'" + CE + "','paid',gen_random_uuid())");
    await db.exec("insert into invoices(id,customer_id,status) values (gen_random_uuid(),'" + CE + "','draft')");
    expect((await q("select public.auto_close_notifications(null) n"))[0].n).toBe(0);
    expect((await note(id)).resolution).toBeNull();
  });

  it("unit card bells close when the card is approved", async () => {
    const id = await bell("unit_content_draft", PM, "{}", "Unit card to approve: X");
    await db.exec("update product_media set status = 'approved' where id = '" + PM + "'");
    expect((await note(id)).resolution_note).toBe("Auto-closed: unit card approved");
  });

  it("nothing is deleted, and a reopened bell stays open", async () => {
    const before = (await q("select count(*)::int n from notifications"))[0].n;
    await db.exec("update notifications set resolved_at = null, resolution = null, resolution_note = null where type = 'unit_content_draft'");
    expect((await q("select count(*)::int n from notifications where resolved_at is null and type = 'unit_content_draft'"))[0].n).toBe(1);
    expect((await q("select count(*)::int n from notifications"))[0].n).toBe(before);
  });

  it("only the owner can mark their bells (RLS)", async () => {
    const pol = await q("select polname, pg_get_expr(polqual, polrelid) e from pg_policy where polrelid = 'public.notifications'::regclass order by 1");
    expect(pol.map((p) => p.e).every((e: string) => /SELECT auth\.uid\(\)/i.test(e))).toBe(true);
    const fns = await q("select has_function_privilege('authenticated', 'public.auto_close_notifications(uuid[])', 'execute') x");
    expect(fns[0].x).toBe(false);
  });
});

describe("rollback file", () => {
  it("drops every trigger and function it added", () => {
    const rb = readFileSync(resolve(root, "supabase/manual/20261214070000_notification_resolve_rollback.sql"), "utf8");
    for (const t of ["zzz_notif_autoclose_on_insert", "notif_autoclose_quotes", "notif_autoclose_invoices_ins", "notif_autoclose_invoices_upd",
      "notif_autoclose_jobs_ins", "notif_autoclose_jobs_upd", "notif_autoclose_leads", "notif_autoclose_product_media"]) expect(rb).toContain("drop trigger if exists " + t);
    expect(rb).toContain("drop function if exists public.notification_moved_on_reason");
  });
});
