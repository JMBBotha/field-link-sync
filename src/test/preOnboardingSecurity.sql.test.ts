import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261223060000_pre_onboarding_security.sql";
const JOHAN = "1e795a9b-f8bd-4af5-8f28-5e0426101daa";
const OTHER_ADMIN = "aaaaaaaa-0000-0000-0000-0000000000a2";
const MASSAIR = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const PARTNER = "bbbbbbbb-0000-0000-0000-0000000000b2";

describe("pre-onboarding security SQL", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid, email text);
      INSERT INTO auth.me VALUES ('${JOHAN}', 'johan@0800becool.co.za');
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
      INSERT INTO auth.users VALUES
        ('${JOHAN}', 'johan@0800becool.co.za'),
        ('${OTHER_ADMIN}', 'partner@example.com');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('email', email) FROM auth.me LIMIT 1
      $$;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TYPE public.app_role AS ENUM ('admin','field_agent','dispatcher','viewer','platform_super_admin','platform_ops');
      CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, company_id uuid, participant_type text);
      CREATE TABLE public.company_members (user_id uuid, company_id uuid);
      CREATE FUNCTION public.has_role(uid uuid, role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = uid AND r.role = $2)
      $$;
      CREATE FUNCTION public.p4_is_platform() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.get_user_company_id(uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT company_id FROM public.profiles WHERE id = $1
      $$;
      CREATE FUNCTION public.caller_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT company_id FROM public.profiles WHERE id = auth.uid()
      $$;
      CREATE FUNCTION public.is_field_tech_only(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.is_sales_rep(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.is_ops_user(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public.is_company_member(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (SELECT 1 FROM public.company_members WHERE user_id = $1 AND company_id = $2)
      $$;
      CREATE FUNCTION public.p4_co_ok(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public._acct_is_office(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT public.caller_company_id() = $1
      $$;
      CREATE TABLE public.fnb_alert_movements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id uuid NOT NULL, alert_key text NOT NULL, txn_date date NOT NULL, amount numeric NOT NULL
      );
      CREATE TABLE public.bank_waiting_payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id uuid NOT NULL, invoice_id uuid NOT NULL, amount numeric NOT NULL, status text NOT NULL DEFAULT 'waiting'
      );
      CREATE TABLE public.audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        table_name text, record_id uuid, action text, user_id uuid, company_id uuid
      );
      CREATE TABLE public.admin_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        setting_key text UNIQUE NOT NULL, setting_value jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      CREATE TABLE public.app_usage_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid, event_type text NOT NULL
      );
      INSERT INTO public.user_roles VALUES ('${JOHAN}', 'admin'), ('${OTHER_ADMIN}', 'admin');
      INSERT INTO public.profiles VALUES
        ('${JOHAN}', '${MASSAIR}', 'staff'),
        ('${OTHER_ADMIN}', '${PARTNER}', 'staff');
      INSERT INTO public.company_members VALUES ('${JOHAN}', '${MASSAIR}'), ('${OTHER_ADMIN}', '${PARTNER}');
      INSERT INTO public.fnb_alert_movements (company_id, alert_key, txn_date, amount)
        VALUES ('${MASSAIR}', 'alert-1', DATE '2026-12-01', 100);
      INSERT INTO public.audit_log (table_name, record_id, action, company_id)
        VALUES ('quotes', gen_random_uuid(), 'update', NULL),
               ('quotes', gen_random_uuid(), 'update', '${MASSAIR}'),
               ('quotes', gen_random_uuid(), 'update', '${PARTNER}');
      INSERT INTO public.admin_settings (setting_key, setting_value) VALUES
        ('broadcast_radius_sales', '{"radius_km":30}'),
        ('call_report_email', '"reports@example.com"');
      INSERT INTO public.app_usage_events (user_id, event_type) VALUES ('${JOHAN}', 'login');
      ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.app_usage_events ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.audit_log, public.admin_settings, public.app_usage_events TO authenticated;
    `);

    // The live migration also rewrites bank SECURITY DEFINER helpers that this
    // stub does not create. Apply the policy half, then the owner/email functions.
    const full = readFileSync(MIGRATION, "utf8");
    const policySql = full
      .split("-- SECURITY DEFINER writers must still refuse")[0]
      + "\n"
      + full.slice(full.indexOf("-- 2a) audit_log"));
    await db.exec(policySql);
    await db.exec(`
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      GRANT SELECT ON auth.me, auth.users TO authenticated, anon;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
      GRANT EXECUTE ON FUNCTION auth.jwt() TO authenticated, anon;
      GRANT USAGE ON SCHEMA public TO authenticated, anon;
      GRANT SELECT ON public.user_roles, public.profiles, public.company_members TO authenticated;
      GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.caller_company_id() TO authenticated;
      GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated;
      GRANT EXECUTE ON FUNCTION public._acct_is_office(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.p4_co_ok(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.is_field_tech_only(uuid) TO authenticated;
    `);
  });

  it("lets Johan count as platform owner and refuses another company admin", async () => {
    const johan = await db.query<{ ok: boolean }>(`SELECT public.is_platform_owner() AS ok`);
    expect(johan.rows[0].ok).toBe(true);
    await db.exec(`UPDATE auth.me SET uid = '${OTHER_ADMIN}', email = 'partner@example.com'`);
    const partner = await db.query<{ ok: boolean }>(`SELECT public.is_platform_owner() AS ok`);
    expect(partner.rows[0].ok).toBe(false);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });

  it("hides Massair bank alerts from a partner office user", async () => {
    await db.exec(`UPDATE auth.me SET uid = '${OTHER_ADMIN}', email = 'partner@example.com'`);
    await db.exec(`SET ROLE authenticated`);
    const rows = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.fnb_alert_movements`);
    expect(rows.rows[0].n).toBe("0");
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });

  it("lets a partner admin read only that company's audit rows", async () => {
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${OTHER_ADMIN}', email = 'partner@example.com'`);
    await db.exec(`SET ROLE authenticated`);
    const rows = await db.query<{ company_id: string | null }>(`SELECT company_id FROM public.audit_log`);
    expect(rows.rows.length).toBe(1);
    expect(rows.rows.every((r) => r.company_id === PARTNER)).toBe(true);
    expect(rows.rows.some((r) => r.company_id == null)).toBe(false);
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });

  it("lets a company admin read broadcast radius and hides call_report_email", async () => {
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${OTHER_ADMIN}', email = 'partner@example.com'`);
    await db.exec(`SET ROLE authenticated`);
    const rows = await db.query<{ setting_key: string }>(`SELECT setting_key FROM public.admin_settings ORDER BY setting_key`);
    expect(rows.rows.map((r) => r.setting_key)).toEqual(["broadcast_radius_sales"]);
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });
});
