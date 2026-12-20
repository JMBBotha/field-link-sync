import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = "supabase/migrations/20261220210000_quote_archive_audit_action.sql";
const ROLLBACK = "supabase/manual/20261220210000_quote_archive_audit_action_rollback.sql";
const ADMIN = "aaaaaaaa-0000-0000-0000-0000000000a1";
const COMPANY = "aaaaaaaa-0000-0000-0000-000000000001";
const QUOTE = "22222222-0000-0000-0000-000000000043";

const LIVE_0027_ARCHIVE = `
CREATE OR REPLACE FUNCTION public.quote_archive(p_quote uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes; v_read int;
BEGIN
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Give a reason for archiving this quote'; END IF;
  q := public._quote_admin_row(p_quote);
  IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Quote % is already archived', coalesce(q.quote_number, ''); END IF;
  INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('quotes', q.id, 'archive', public._quote_snapshot(q.id), jsonb_build_object('reason', btrim(p_reason)), auth.uid(), q.company_id);
  UPDATE public.quotes SET archived_at = now(), archived_by = auth.uid(), archive_reason = btrim(p_reason) WHERE id = q.id;
  UPDATE public.notifications n SET read = true
   WHERE NOT coalesce(n.read, false) AND (n.related_id = q.id OR n.metadata->>'quote_id' = q.id::text);
  GET DIAGNOSTICS v_read = ROW_COUNT;
  RETURN jsonb_build_object('archived', true, 'quote_id', q.id, 'quote_number', q.quote_number, 'notifications_marked_read', v_read);
END $function$;

CREATE OR REPLACE FUNCTION public.quote_unarchive(p_quote uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes;
BEGIN
  q := public._quote_admin_row(p_quote);
  IF q.archived_at IS NULL THEN RAISE EXCEPTION 'Quote % is not archived', coalesce(q.quote_number, ''); END IF;
  UPDATE public.quotes SET archived_at = NULL, archived_by = NULL, archive_reason = NULL WHERE id = q.id;
  INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('quotes', q.id, 'unarchive', jsonb_build_object('archived_at', q.archived_at, 'archived_by', q.archived_by, 'archive_reason', q.archive_reason),
          NULL, auth.uid(), q.company_id);
  RETURN jsonb_build_object('archived', false, 'quote_id', q.id, 'quote_number', q.quote_number);
END $function$;
`;

describe("quote archive audit action", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  it("writes action update and leaves the insert/update/delete check in place", () => {
    expect(sql).toMatch(/VALUES \('quotes', q\.id, 'update'/);
    expect(sql).toMatch(/'event', 'archive'/);
    expect(sql).toMatch(/'event', 'unarchive'/);
    expect(sql).not.toMatch(/q\.id, 'archive'/);
    expect(sql).not.toMatch(/q\.id, 'unarchive'/);
    expect(sql).not.toMatch(/ALTER TABLE public\.audit_log/i);
    expect(sql).not.toMatch(/DROP CONSTRAINT/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).toMatch(/NOT APPLIED/);
  });
});

describe("quote archive against live audit_log_action_check", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.me (uid uuid);
      INSERT INTO auth.me VALUES ('${ADMIN}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.me LIMIT 1 $$;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE FUNCTION public.has_role(uid uuid, role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
      CREATE FUNCTION public.caller_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '${COMPANY}'::uuid $$;
      CREATE TABLE public.quotes (
        id uuid PRIMARY KEY,
        company_id uuid NOT NULL,
        quote_number text,
        archived_at timestamptz,
        archived_by uuid,
        archive_reason text
      );
      CREATE TABLE public.notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        related_id uuid,
        metadata jsonb,
        read boolean DEFAULT false
      );
      CREATE TABLE public.audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        table_name text NOT NULL,
        record_id uuid NOT NULL,
        action text NOT NULL CONSTRAINT audit_log_action_check CHECK (action IN ('insert', 'update', 'delete')),
        old_data jsonb,
        new_data jsonb,
        user_id uuid,
        company_id uuid,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE FUNCTION public._quote_admin_row(p_quote uuid) RETURNS public.quotes
      LANGUAGE plpgsql AS $$
      DECLARE q public.quotes;
      BEGIN
        SELECT * INTO q FROM public.quotes WHERE id = p_quote;
        RETURN q;
      END $$;
      CREATE FUNCTION public._quote_snapshot(p_quote uuid) RETURNS jsonb
      LANGUAGE sql AS $$ SELECT jsonb_build_object('quote', (SELECT to_jsonb(q) FROM public.quotes q WHERE q.id = p_quote)) $$;
      INSERT INTO public.quotes (id, company_id, quote_number) VALUES ('${QUOTE}', '${COMPANY}', 'Q-2026-0043');
      INSERT INTO public.notifications (related_id, read) VALUES ('${QUOTE}', false);
    `);
    await db.exec(LIVE_0027_ARCHIVE);
  });

  it("reproduces the live failure: archive writes action archive and the quote stays", async () => {
    await expect(db.query(`SELECT public.quote_archive('${QUOTE}', 'No activity for 30 days')`))
      .rejects.toThrow(/audit_log_action_check/);
    const row = await db.query<{ archived_at: string | null }>(`SELECT archived_at FROM public.quotes WHERE id = '${QUOTE}'`);
    expect(row.rows[0].archived_at).toBeNull();
    const audits = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM public.audit_log`);
    expect(audits.rows[0].n).toBe("0");
  });

  it("after the migration, archive succeeds and records an update audit row", async () => {
    await db.exec(readFileSync(MIGRATION, "utf8"));
    const archived = await db.query<{ quote_archive: { archived: boolean; quote_number: string; notifications_marked_read: number } }>(
      `SELECT public.quote_archive('${QUOTE}', 'No activity for 30 days') AS quote_archive`,
    );
    expect(archived.rows[0].quote_archive.archived).toBe(true);
    expect(archived.rows[0].quote_archive.quote_number).toBe("Q-2026-0043");
    expect(archived.rows[0].quote_archive.notifications_marked_read).toBe(1);

    const quote = await db.query<{ archived_at: string | null; archive_reason: string | null; auto_archived: boolean }>(
      `SELECT archived_at, archive_reason, auto_archived FROM public.quotes WHERE id = '${QUOTE}'`,
    );
    expect(quote.rows[0].archived_at).toBeTruthy();
    expect(quote.rows[0].archive_reason).toBe("No activity for 30 days");
    expect(quote.rows[0].auto_archived).toBe(false);

    const audit = await db.query<{ action: string; event: string; reason: string }>(
      `SELECT action, new_data->>'event' AS event, new_data->>'reason' AS reason
         FROM public.audit_log WHERE record_id = '${QUOTE}' AND new_data->>'event' = 'archive'`,
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ action: "update", event: "archive", reason: "No activity for 30 days" });
  });

  it("unarchive succeeds and records an update audit row", async () => {
    const undone = await db.query<{ quote_unarchive: { archived: boolean } }>(
      `SELECT public.quote_unarchive('${QUOTE}') AS quote_unarchive`,
    );
    expect(undone.rows[0].quote_unarchive.archived).toBe(false);
    const quote = await db.query<{ archived_at: string | null }>(`SELECT archived_at FROM public.quotes WHERE id = '${QUOTE}'`);
    expect(quote.rows[0].archived_at).toBeNull();
    const audit = await db.query<{ action: string; event: string }>(
      `SELECT action, new_data->>'event' AS event FROM public.audit_log
        WHERE record_id = '${QUOTE}' AND new_data->>'event' = 'unarchive'`,
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ action: "update", event: "unarchive" });
  });

  it("rollback restores the live bodies that the check constraint rejects", async () => {
    await db.exec(readFileSync(ROLLBACK, "utf8"));
    await expect(db.query(`SELECT public.quote_archive('${QUOTE}', 'again')`))
      .rejects.toThrow(/audit_log_action_check/);
  });
});
