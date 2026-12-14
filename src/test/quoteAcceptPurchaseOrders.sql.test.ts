/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

// 0035: quote accepted -> draft purchase order (Johan 14 Dec 07:47). Real SQL, stub schema shaped like production.
const CT = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PEYPER = "1baecf4d-923e-4fee-9933-ce4683316832";
const DAIKIN = "db337ffc-9318-4083-93dd-fbdd1a5e25cf";
const FOURWAYS = "64dad53f-73f5-4cbb-9c39-6b298aeb8c41";
const MASSAIR = "8d752820-fe99-4a37-b980-d93311db25b7";
const P_FTXF = "10000000-0000-4000-8000-000000000001";
const P_ELEC = "10000000-0000-4000-8000-000000000002";
const P_SAMS = "10000000-0000-4000-8000-000000000003";
const P_PIPE = "10000000-0000-4000-8000-000000000004";
const Q72 = "bfaf3d15-5bc3-4672-9f8f-ec1ac0bf4b82";
const Q80 = "20000000-0000-4000-8000-000000000080";
const Q81 = "20000000-0000-4000-8000-000000000081";
const Q82 = "20000000-0000-4000-8000-000000000082";
const JOB = "30000000-0000-4000-8000-000000000001";

const SCHEMA = `
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE SCHEMA auth;
  CREATE TABLE auth.me (uid uuid);
  INSERT INTO auth.me VALUES ('${ADMIN}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
  CREATE TABLE public.companies (id uuid PRIMARY KEY);
  INSERT INTO public.companies VALUES ('${CT}');
  CREATE FUNCTION public.po_office_ok(_company uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT auth.uid() = '${ADMIN}'::uuid AND _company = '${CT}'::uuid $$;
  CREATE TABLE public.company_profiles (id uuid PRIMARY KEY, company_id uuid, address_lines text[]);
  INSERT INTO public.company_profiles VALUES ('40000000-0000-4000-8000-000000000001', '${CT}', ARRAY['9A Cabernet Rd','Blackheath','Cape Town 7580']);
  CREATE FUNCTION public.default_company_profile(c uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT id FROM public.company_profiles WHERE company_id = c LIMIT 1 $$;
  CREATE TABLE public.customers (id uuid PRIMARY KEY, company_id uuid, name text);
  INSERT INTO public.customers VALUES ('${PEYPER}', '${CT}', 'Johan Peyper');
  CREATE TABLE public.suppliers (id uuid PRIMARY KEY, name text, main_email text, order_emails text[] NOT NULL DEFAULT '{}', our_account_number text);
  INSERT INTO public.suppliers VALUES
    ('${DAIKIN}', 'DAIKIN AIR CONDITIONING ', 'orders@daikin.co.za', '{}', NULL),
    ('${FOURWAYS}', 'Fourways', NULL, ARRAY['sales@fourwaysgroup.co.za'], 'MAS70001'),
    ('${MASSAIR}', 'MASSAIR CT - FIXED INSTALL PRICES', NULL, '{}', NULL);
  CREATE TABLE public.supplier_products (id uuid PRIMARY KEY, supplier_id uuid, product_code text, short_name text, description text, cost_price numeric, product_type text);
  INSERT INTO public.supplier_products VALUES
    ('${P_FTXF}', '${DAIKIN}', 'FTXF35F', 'Daikin Sensira 12000 BTU', NULL, 10224, 'ac_unit'),
    ('${P_ELEC}', '${MASSAIR}', 'ELEC-ISO-DB-ALLOW', 'Electrical point', NULL, 1629.63, 'labour'),
    ('${P_SAMS}', '${FOURWAYS}', 'AR09BSHGAWK', 'Samsung 9000 BTU', NULL, 6955.82, 'ac_unit'),
    ('${P_PIPE}', '${FOURWAYS}', 'PIPE-14-38', 'Copper pipe 1/4 3/8', NULL, NULL, 'consumable');
  CREATE TABLE public.quotes (id uuid PRIMARY KEY, company_id uuid, status text, accepted_at timestamptz, quote_number text, customer_id uuid, customer_name text);
  CREATE TABLE public.quote_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), quote_id uuid, item_name text, quantity numeric, product_id uuid, sort_order int);
  CREATE TABLE public.invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, quote_id uuid, status text, archived_at timestamptz, invoice_number text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, company_id uuid, quote_id uuid, status text, awaiting_stock boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now());
  -- stands in for the live on_quote_accepted trigger, which makes the invoice before ours runs
  CREATE FUNCTION public.create_invoice_from_accepted_quote() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted'
       AND NOT EXISTS (SELECT 1 FROM public.invoices WHERE quote_id = NEW.id) THEN
      INSERT INTO public.invoices (company_id, quote_id, status, invoice_number) VALUES (NEW.company_id, NEW.id, 'draft', 'INV-' || NEW.quote_number);
    END IF;
    RETURN NEW;
  END $$;
  CREATE TABLE public.purchase_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, supplier_id uuid NOT NULL, po_number text NOT NULL, seq int NOT NULL,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','sent','ordered','received','cancelled')),
    invoice_id uuid, job_id uuid, customer_id uuid, client_name text, job_reference text, supplier_account_number text,
    supplier_emails text[] NOT NULL DEFAULT '{}', deliver_to text, notes text, subtotal numeric NOT NULL DEFAULT 0, vat_amount numeric NOT NULL DEFAULT 0,
    total numeric NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    quote_id uuid, sent_at timestamptz, source text, UNIQUE (company_id, po_number)
  );
  ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_source_chk CHECK (source IS NULL OR source IN ('job_shortage', 'invoice'));
  CREATE TABLE public.purchase_order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), po_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE, product_id uuid,
    invoice_item_id uuid, model_code text, description text, qty numeric NOT NULL CHECK (qty > 0), unit_cost_excl_vat numeric NOT NULL CHECK (unit_cost_excl_vat >= 0),
    line_total_excl_vat numeric NOT NULL, sort_order int NOT NULL DEFAULT 0, quote_item_id uuid
  );
  CREATE TABLE public.cf_commitments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, source_key text, status text, updated_at timestamptz);
  CREATE TABLE public.supplier_bills (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, supplier_id uuid, po_id uuid, job_id uuid, bill_date date,
    amount_excl numeric, vat_amount numeric, amount_incl numeric, status text, notes text);
  -- live trigger (production definition, 14 Dec)
  CREATE FUNCTION public.trg_po_received_bill() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.status = 'received' AND OLD.status IS DISTINCT FROM 'received'
       AND NOT EXISTS (SELECT 1 FROM public.supplier_bills WHERE po_id = NEW.id AND status <> 'void') THEN
      INSERT INTO public.supplier_bills (company_id, supplier_id, po_id, job_id, bill_date, amount_excl, vat_amount, amount_incl, status, notes)
      VALUES (NEW.company_id, NEW.supplier_id, NEW.id, NEW.job_id, CURRENT_DATE, NEW.subtotal, NEW.vat_amount, NEW.total, 'draft', 'Draft from ' || NEW.po_number);
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_po_received_bill AFTER UPDATE OF status ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.trg_po_received_bill();
`;

async function quote(db: PGlite, id: string, number: string, items: [string, string | null, number][]) {
  await db.query("INSERT INTO public.quotes (id, company_id, status, quote_number, customer_id, customer_name) VALUES ($1, $2, 'sent', $3, $4, 'Johan Peyper')", [id, CT, number, PEYPER]);
  let i = 0;
  for (const [name, product, qty] of items) {
    i += 1;
    await db.query("INSERT INTO public.quote_items (quote_id, item_name, quantity, product_id, sort_order) VALUES ($1, $2, $3, $4, $5)", [id, name, qty, product, i]);
  }
}
const accept = (db: PGlite, id: string) => db.query("UPDATE public.quotes SET status = 'accepted', accepted_at = now() WHERE id = $1", [id]);
const pos = async (db: PGlite, quoteId: string) =>
  (await db.query<Record<string, any>>("SELECT * FROM public.purchase_orders WHERE quote_id = $1 ORDER BY po_number", [quoteId])).rows;

describe("0035 purchase order on quote accept", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SCHEMA);
    await db.exec("CREATE TRIGGER on_quote_accepted AFTER UPDATE ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.create_invoice_from_accepted_quote();");
    await db.exec(readFileSync("drizzle/migrations/0035_quote_accept_purchase_orders.sql", "utf8"));
    // Peyper-shaped quote: 2 × Daikin FTXF35F, unlinked install line, our own electrical labour line.
    await quote(db, Q72, "Q-2026-0072", [
      ["Daikin Sensira 12,000 BTU wall-mounted inverter", P_FTXF, 2],
      ["Installation, 2 dedicated isolator points", null, 1],
      ["Electrical point from DB board", P_ELEC, 1],
    ]);
  }, 30000);

  it("accepting the quote makes one draft PO with a PO number, supplier cost and VAT", async () => {
    await accept(db, Q72);
    const rows = await pos(db, Q72);
    expect(rows).toHaveLength(1);
    const po = rows[0];
    expect(po.po_number).toBe("PO-Q-2026-0072-01");
    expect(po.status).toBe("draft");
    expect(po.source).toBe("quote_accept");
    expect(po.supplier_id).toBe(DAIKIN);
    expect(po.client_name).toBe("Johan Peyper");
    expect(po.supplier_emails).toEqual(["orders@daikin.co.za"]);
    expect(po.deliver_to).toBe("9A Cabernet Rd, Blackheath, Cape Town 7580");
    expect(Number(po.subtotal)).toBe(20448);
    expect(Number(po.vat_amount)).toBe(3067.2);
    expect(Number(po.total)).toBe(23515.2);
    expect(po.invoice_id).not.toBeNull();
    const lines = (await db.query<Record<string, any>>("SELECT * FROM public.purchase_order_items WHERE po_id = $1", [po.id])).rows;
    expect(lines).toHaveLength(1);
    expect(lines[0].model_code).toBe("FTXF35F");
    expect(Number(lines[0].qty)).toBe(2);
    expect(lines[0].quote_item_id).not.toBeNull();
  });

  it("accepting again does not make a second PO", async () => {
    await db.query("UPDATE public.quotes SET status = 'sent' WHERE id = $1", [Q72]);
    await accept(db, Q72);
    expect(await pos(db, Q72)).toHaveLength(1);
    const r = await db.query<{ r: any }>("SELECT public.create_draft_pos_for_quote($1) AS r", [Q72]);
    expect(r.rows[0].r.created).toEqual([]);
  });

  it("a job made later is linked and waits for stock", async () => {
    await db.query("INSERT INTO public.jobs (id, company_id, quote_id, status) VALUES ($1, $2, $3, 'scheduled')", [JOB, CT, Q72]);
    const po = (await pos(db, Q72))[0];
    expect(po.job_id).toBe(JOB);
    const job = (await db.query<{ awaiting_stock: boolean }>("SELECT awaiting_stock FROM public.jobs WHERE id = $1", [JOB])).rows[0];
    expect(job.awaiting_stock).toBe(true);
  });

  it("Ordered then Received moves the Cash-flow line to in stock, adds the supplier bill, and clears waiting", async () => {
    const po = (await pos(db, Q72))[0];
    const item = (await db.query<{ id: string }>("SELECT id FROM public.purchase_order_items WHERE po_id = $1", [po.id])).rows[0];
    await db.query("INSERT INTO public.cf_commitments (company_id, source_key, status) VALUES ($1, $2, 'needed')", [CT, "po:" + item.id]);

    await db.query("UPDATE public.purchase_orders SET status = 'ordered' WHERE id = $1", [po.id]);
    let row = (await pos(db, Q72))[0];
    expect(row.sent_at).not.toBeNull();
    expect(row.received_at).toBeNull();
    let c = (await db.query<{ status: string }>("SELECT status FROM public.cf_commitments WHERE source_key = $1", ["po:" + item.id])).rows[0];
    expect(c.status).toBe("ordered_paid");

    await db.query("UPDATE public.purchase_orders SET status = 'received' WHERE id = $1", [po.id]);
    row = (await pos(db, Q72))[0];
    expect(row.received_at).not.toBeNull();
    c = (await db.query<{ status: string }>("SELECT status FROM public.cf_commitments WHERE source_key = $1", ["po:" + item.id])).rows[0];
    expect(c.status).toBe("in_stock");
    const bills = (await db.query<Record<string, any>>("SELECT * FROM public.supplier_bills WHERE po_id = $1", [po.id])).rows;
    expect(bills).toHaveLength(1);
    expect(Number(bills[0].amount_incl)).toBe(23515.2);
    const job = (await db.query<{ awaiting_stock: boolean }>("SELECT awaiting_stock FROM public.jobs WHERE id = $1", [JOB])).rows[0];
    expect(job.awaiting_stock).toBe(false);
  });

  it("a received PO cannot be moved back", async () => {
    const po = (await pos(db, Q72))[0];
    await expect(db.query("UPDATE public.purchase_orders SET status = 'ordered' WHERE id = $1", [po.id])).rejects.toThrow(/already received/);
  });

  it("two suppliers make -01 and -02; materials without a cost still go on at R0", async () => {
    await quote(db, Q80, "Q-2026-0080", [
      ["Daikin Sensira", P_FTXF, 1],
      ["Samsung 9000", P_SAMS, 2],
      ["Copper pipe", P_PIPE, 6],
    ]);
    await accept(db, Q80);
    const rows = await pos(db, Q80);
    expect(rows.map((r) => r.po_number)).toEqual(["PO-Q-2026-0080-01", "PO-Q-2026-0080-02"]);
    const fw = rows.find((r) => r.supplier_id === FOURWAYS)!;
    expect(fw.supplier_account_number).toBe("MAS70001");
    expect(fw.supplier_emails).toEqual(["sales@fourwaysgroup.co.za"]);
    const lines = (await db.query<Record<string, any>>("SELECT model_code, unit_cost_excl_vat FROM public.purchase_order_items WHERE po_id = $1 ORDER BY sort_order", [fw.id])).rows;
    expect(lines.map((l) => l.model_code)).toEqual(["AR09BSHGAWK", "PIPE-14-38"]);
    expect(Number(lines[1].unit_cost_excl_vat)).toBe(0);
  });

  it("a quote with only labour makes no PO", async () => {
    await quote(db, Q81, "Q-2026-0081", [["Electrical point", P_ELEC, 1], ["Install", null, 1]]);
    await accept(db, Q81);
    expect(await pos(db, Q81)).toHaveLength(0);
  });

  it("a PO problem never blocks the acceptance", async () => {
    await quote(db, Q82, "Q-2026-0082", [["Daikin Sensira", P_FTXF, 1]]);
    await db.exec("ALTER TABLE public.purchase_order_items RENAME TO poi_hidden;");
    try {
      await accept(db, Q82);
    } finally {
      await db.exec("ALTER TABLE public.poi_hidden RENAME TO purchase_order_items;");
    }
    const q = (await db.query<{ status: string }>("SELECT status FROM public.quotes WHERE id = $1", [Q82])).rows[0];
    expect(q.status).toBe("accepted");
    expect(await pos(db, Q82)).toHaveLength(0);
    // the office button makes it afterwards
    const r = await db.query<{ r: any }>("SELECT public.create_draft_pos_for_quote($1) AS r", [Q82]);
    expect(r.rows[0].r.created[0].po_number).toBe("PO-Q-2026-0082-01");
  });

  it("the office button refuses a quote that is not accepted, and a non-office user", async () => {
    const id = "20000000-0000-4000-8000-000000000083";
    await quote(db, id, "Q-2026-0083", [["Daikin Sensira", P_FTXF, 1]]);
    await expect(db.query("SELECT public.create_draft_pos_for_quote($1)", [id])).rejects.toThrow(/accepted quote/);
    await db.exec("UPDATE auth.me SET uid = '" + REP + "';");
    try {
      await expect(db.query("SELECT public.create_draft_pos_for_quote($1)", [Q72])).rejects.toThrow(/Not allowed/);
    } finally {
      await db.exec("UPDATE auth.me SET uid = '" + ADMIN + "';");
    }
  });

  it("the rollback removes the automation and leaves the POs", async () => {
    await db.exec(readFileSync("drizzle/rollback/0035_quote_accept_purchase_orders_rollback.sql", "utf8"));
    const t = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname LIKE 'trg_%po_%' AND tgname <> 'trg_po_received_bill'");
    expect(t.rows[0].n).toBe(0);
    expect((await pos(db, Q72)).length).toBe(1);
  });
});
