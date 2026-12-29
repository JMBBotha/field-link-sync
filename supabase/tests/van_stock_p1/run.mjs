// Van stock P1 ledger checks. Dummy companies only. Does not touch production.
// node supabase/tests/van_stock_p1/run.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = new PGlite();
const fail = (m) => { console.error("FAIL", m); process.exitCode = 1; };
const q = async (sql) => (await db.query(sql)).rows;
const one = async (sql) => (await q(sql))[0];

await db.exec(`
CREATE SCHEMA auth; CREATE TABLE auth.me(uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT uid FROM auth.me LIMIT 1';
CREATE TABLE okco(company_id uuid);
CREATE FUNCTION public._cf_ok(c uuid) RETURNS boolean LANGUAGE sql AS 'SELECT EXISTS(SELECT 1 FROM okco WHERE company_id=c)';
CREATE FUNCTION public._stock_reject_bot() RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$;
CREATE FUNCTION public.caller_company_id() RETURNS uuid LANGUAGE sql AS 'SELECT company_id FROM okco LIMIT 1';
CREATE FUNCTION public.fl_is_company_office(u uuid, c uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.stock_qty_counts(k text, d uuid, l uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.material_avg_cost(i uuid, t timestamptz DEFAULT now()) RETURNS numeric LANGUAGE sql AS 'SELECT 10::numeric';
CREATE TABLE companies(id uuid PRIMARY KEY);
CREATE TABLE profiles(id uuid PRIMARY KEY, company_id uuid, full_name text);
CREATE TABLE user_roles(user_id uuid, role text);
CREATE TABLE cf_stock_items(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, item text NOT NULL,
  model_code text, qty_on_hand numeric NOT NULL DEFAULT 0, unit_cost_excl numeric NOT NULL DEFAULT 0,
  stock_unit text NOT NULL DEFAULT 'each', pack_size numeric NOT NULL DEFAULT 1, product_id uuid,
  active boolean NOT NULL DEFAULT true, last_counted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stock_units(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, stock_item_id uuid, product_id uuid, supplier_code text, origin text, unit_cost_excl numeric);
CREATE TABLE stock_counts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, counted_on date, status text, created_by uuid, posted_at timestamptz, posted_by uuid);
CREATE TABLE stock_count_lines(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), count_id uuid, company_id uuid, stock_item_id uuid, bucket text,
  system_qty numeric, counted_qty numeric, reason text, movement_id uuid
);
CREATE TABLE stock_movements(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, kind text NOT NULL, bucket text NOT NULL,
  stock_item_id uuid, product_id uuid, item_label text NOT NULL, qty numeric NOT NULL, unit_cost_excl numeric,
  vat_amount numeric, job_id uuid, supplier_document_id uuid, supplier_document_line_id uuid, serial_no text,
  unit_id uuid, reason text, allowance_id uuid, count_line_id uuid, transfer_id uuid, created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(), value_adjust numeric NOT NULL DEFAULT 0
);
CREATE FUNCTION public._stock_move(
  p_company uuid, p_kind text, p_bucket text, p_item uuid, p_product uuid, p_label text,
  p_qty numeric, p_cost numeric, p_vat numeric, p_job uuid, p_doc uuid, p_line uuid,
  p_serial text, p_unit uuid, p_reason text, p_allowance uuid, p_count_line uuid, p_transfer uuid
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO stock_movements(company_id, kind, bucket, stock_item_id, product_id, item_label, qty, unit_cost_excl, reason, count_line_id, transfer_id, created_by)
  VALUES (p_company, p_kind, p_bucket, p_item, p_product, p_label, p_qty, p_cost, p_reason, p_count_line, p_transfer, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
`);

const ct = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const ind = "7b0a1ac1-de4c-57c2-9274-49afe4344719";
await db.exec(`
INSERT INTO companies VALUES ('${ct}'), ('${ind}');
INSERT INTO auth.me VALUES ('00000000-0000-0000-0000-0000000000a1');
INSERT INTO okco VALUES ('${ct}');
`);

const mig = fs.readFileSync(path.join(here, "../../migrations/20261229140000_van_stock_p1.sql"), "utf8");
await db.exec(mig);
await db.exec(fs.readFileSync(path.join(here, "../../migrations/20261229160000_van_stock_sir_air_items.sql"), "utf8"));
await db.exec(fs.readFileSync(path.join(here, "../../migrations/20261229180000_van_stock_trunking.sql"), "utf8"));

const locs = await q(`SELECT company_id, kind, name FROM stock_locations ORDER BY name`);
if (locs.length !== 3) fail("Massair CT should get warehouse + 2 vans, got " + JSON.stringify(locs));
if (locs.some((l) => l.company_id !== ct)) fail("seed wrote a company other than Massair CT");
if ((await one(`SELECT count(*)::int n FROM stock_locations WHERE company_id='${ind}'`)).n !== 0) fail("Massair Ind CC must stay untouched");
if ((await one(`SELECT count(*)::int n FROM stock_location_pars WHERE company_id='${ct}'`)).n !== 122) fail("each van should get 61 Sir Air pars");
const trunk = await one(`SELECT category, par_qty FROM stock_location_pars WHERE company_id='${ct}' AND item_label='Trunking 100 × 40' LIMIT 1`);
if (trunk.category !== "Trunking" || Number(trunk.par_qty) !== 2) fail("100x40 trunking missing " + JSON.stringify(trunk));
if ((await one(`SELECT count(*)::int n FROM stock_location_pars WHERE company_id='${ct}' AND item_label='Brackets'`)).n !== 0) fail("generic Brackets par should be replaced");
const detail = await one(`SELECT spec, pack_label, supplier_ref, category FROM stock_location_pars WHERE company_id='${ct}' AND item_label='Copper pipe 3/8' LIMIT 1`);
if (detail.pack_label !== "18 m coil" || detail.supplier_ref !== "Sir Air" || detail.category !== "Pipe") fail("3/8 copper detail missing " + JSON.stringify(detail));
if ((await one(`SELECT count(*)::int n FROM cf_stock_items WHERE company_id='${ind}'`)).n !== 0) fail("Massair Ind CC stock items must stay untouched");

const item = await one(`SELECT id FROM cf_stock_items WHERE company_id='${ct}' AND item='Copper pipe 1/4'`);
await db.exec(`INSERT INTO stock_movements(company_id, kind, bucket, stock_item_id, item_label, qty, unit_cost_excl) VALUES ('${ct}','receive','material_pool','${item.id}','Copper pipe 1/4',40,10)`);

const van = await one(`SELECT id FROM stock_locations WHERE company_id='${ct}' AND name='Van 1'`);
const moved = await one(`SELECT stock_transfer_to_van('${van.id}', '[{"stock_item_id":"${item.id}","item_label":"Copper pipe 1/4","qty":10}]') AS r`);
if (Number(moved.r.moved) !== 1) fail("transfer should move one line " + JSON.stringify(moved));
const pair = await q(`SELECT qty, location_id, transfer_id FROM stock_movements WHERE kind='transfer' ORDER BY qty`);
if (pair.length !== 2 || Number(pair[0].qty) !== -10 || Number(pair[1].qty) !== 10) fail("transfer must be a pair " + JSON.stringify(pair));
if (pair[0].transfer_id !== pair[1].transfer_id) fail("pair must share transfer_id");
const companyQty = await one(`SELECT coalesce(sum(qty),0) AS q FROM stock_movements WHERE stock_item_id='${item.id}' AND bucket='material_pool'`);
if (Number(companyQty.q) !== 40) fail("company total must stay 40, got " + companyQty.q);
const wh = await one(`SELECT stock_location_qty('${ct}','${item.id}', (SELECT id FROM stock_locations WHERE kind='warehouse' AND company_id='${ct}')) AS q`);
const vanQty = await one(`SELECT stock_location_qty('${ct}','${item.id}','${van.id}') AS q`);
if (Number(wh.q) !== 30 || Number(vanQty.q) !== 10) fail(`warehouse 30 / van 10 expected, got ${wh.q} / ${vanQty.q}`);

let blocked = false;
try {
  await db.query(`SELECT stock_transfer_to_van('${van.id}', '[{"stock_item_id":"${item.id}","qty":99}]')`);
} catch { blocked = true; }
if (!blocked) fail("transfer must refuse more than the warehouse holds");

if (!process.exitCode) console.log("van stock P1 ok");
