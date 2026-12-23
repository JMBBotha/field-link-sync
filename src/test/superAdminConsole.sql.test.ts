import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261223070000_super_admin_console.sql";
const JOHAN = "1e795a9b-f8bd-4af5-8f28-5e0426101daa";
const OTHER = "aaaaaaaa-0000-0000-0000-0000000000a2";
const MASSAIR = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
const PARTNER = "bbbbbbbb-0000-0000-0000-0000000000b2";

describe("super-admin console SQL", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid, email text);
      INSERT INTO auth.me VALUES ('${JOHAN}', 'johan@0800becool.co.za');
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now(),
        last_sign_in_at timestamptz, banned_until timestamptz
      );
      INSERT INTO auth.users (id, email, created_at, last_sign_in_at) VALUES
        ('${JOHAN}', 'johan@0800becool.co.za', now() - interval '10 days', now()),
        ('${OTHER}', 'partner@example.com', now() - interval '2 days', NULL);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT jsonb_build_object('email', email) FROM auth.me LIMIT 1
      $$;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TYPE public.app_role AS ENUM ('admin','field_agent','dispatcher','viewer');
      CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
      CREATE TABLE public.companies (
        id uuid PRIMARY KEY, name text, status text DEFAULT 'active',
        plan_code text DEFAULT 'standard', plan_status text DEFAULT 'active',
        mandy_enabled boolean DEFAULT true, is_master boolean DEFAULT false,
        created_at timestamptz DEFAULT now(), updated_at timestamptz
      );
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, company_id uuid, full_name text);
      CREATE TABLE public.quotes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, quote_number text,
        customer_name text, status text, total numeric, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, invoice_number text,
        customer_name text, status text, grand_total numeric, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, title text,
        status text, scheduled_for timestamptz, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.leads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, customer_name text,
        lead_status text, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.customers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, name text,
        email text, created_at timestamptz DEFAULT now()
      );
      CREATE FUNCTION public.caller_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT company_id FROM public.profiles WHERE id = auth.uid()
      $$;
      CREATE FUNCTION public.is_platform_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT auth.uid() IS NOT NULL AND lower(coalesce(auth.jwt() ->> 'email', '')) = 'johan@0800becool.co.za'
      $$;
      INSERT INTO public.companies (id, name, is_master) VALUES
        ('${MASSAIR}', 'Massair CT', true),
        ('${PARTNER}', 'Cape Air Demo', false);
      INSERT INTO public.profiles VALUES
        ('${JOHAN}', '${MASSAIR}', 'Johan Botha'),
        ('${OTHER}', '${PARTNER}', 'Pat Partner');
      INSERT INTO public.user_roles VALUES ('${JOHAN}', 'admin'), ('${OTHER}', 'admin');
      INSERT INTO public.quotes (company_id, quote_number, customer_name, status, total)
        VALUES ('${PARTNER}', 'Q-1', 'Ada', 'sent', 100);
    `);
    await db.exec(readFileSync(MIGRATION, "utf8"));
    await db.exec(`
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      GRANT SELECT ON auth.me, auth.users TO authenticated, anon;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
      GRANT EXECUTE ON FUNCTION auth.jwt() TO authenticated, anon;
      GRANT USAGE ON SCHEMA public TO authenticated, anon;
      GRANT SELECT ON public.super_admin_audit_log, public.platform_error_logs, public.feature_flags TO authenticated;
      GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated;
      GRANT EXECUTE ON FUNCTION public.caller_company_id() TO authenticated;
      GRANT EXECUTE ON FUNCTION public.super_admin_list_users() TO authenticated;
      GRANT EXECUTE ON FUNCTION public.super_admin_inspect_company(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.super_admin_set_company_status(uuid, text) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.log_client_error(text, text, text, jsonb) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.is_feature_enabled(text, uuid) TO authenticated;
    `);
  });

  it("lets Johan list users and refuses another company admin", async () => {
    const rows = await db.query<{ super_admin_list_users: unknown }>(`SELECT public.super_admin_list_users()`);
    expect(JSON.stringify(rows.rows[0])).toMatch(/partner@example.com/);
    await db.exec(`UPDATE auth.me SET uid = '${OTHER}', email = 'partner@example.com'`);
    await expect(db.query(`SELECT public.super_admin_list_users()`)).rejects.toThrow(/Not authorized/);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });

  it("hides the audit log from a partner admin and blocks updates", async () => {
    await db.query(`SELECT public.super_admin_inspect_company('${PARTNER}')`);
    await db.exec(`SET ROLE authenticated`);
    const mine = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.super_admin_audit_log`);
    expect(Number(mine.rows[0].n)).toBeGreaterThan(0);
    await db.exec(`RESET ROLE`);
    await db.exec(`UPDATE auth.me SET uid = '${OTHER}', email = 'partner@example.com'`);
    await db.exec(`SET ROLE authenticated`);
    const hidden = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.super_admin_audit_log`);
    expect(hidden.rows[0].n).toBe("0");
    await db.exec(`RESET ROLE`);
    await expect(db.exec(`UPDATE public.super_admin_audit_log SET action = 'tamper'`)).rejects.toThrow(/append-only/);
    await expect(db.exec(`DELETE FROM public.super_admin_audit_log`)).rejects.toThrow(/append-only/);
    await db.exec(`UPDATE auth.me SET uid = '${JOHAN}', email = 'johan@0800becool.co.za'`);
  });

  it("suspends a partner company and writes an audit row", async () => {
    await db.query(`SELECT public.super_admin_set_company_status('${PARTNER}', 'on_hold')`);
    const st = await db.query<{ status: string }>(`SELECT status FROM public.companies WHERE id = '${PARTNER}'`);
    expect(st.rows[0].status).toBe("on_hold");
    const log = await db.query<{ action: string }>(`SELECT action FROM public.super_admin_audit_log WHERE action = 'company_suspend'`);
    expect(log.rows.length).toBeGreaterThan(0);
  });

  it("rate-limits nothing on the first client error and redacts a password", async () => {
    await db.query(`SELECT public.log_client_error('password=hunter2 boom', 'error', '/admin/quotes', '{"stack":"token=abc"}'::jsonb)`);
    const row = await db.query<{ message: string }>(`SELECT message FROM public.platform_error_logs ORDER BY created_at DESC LIMIT 1`);
    expect(row.rows[0].message).not.toMatch(/hunter2/);
  });
});
