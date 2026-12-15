-- Company-scope fixes, 15 Dec 2026 (Johan: Massair CT must not read Ind CC data). Rollback: 20261215_company_scope_rollback.sql
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';

-- 1. My commission: only the caller's current company
CREATE OR REPLACE FUNCTION public.get_sales_tracker(p_rep_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_cos uuid[]; v_master uuid; v_rows jsonb; v_co uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  -- 15 Dec 2026: only the user's CURRENT company (profile company), never every company they own.
  v_co := public.get_user_company_id(v_uid);
  v_cos := ARRAY(SELECT company_id FROM public.company_members WHERE user_id = v_uid AND role = 'admin' AND is_owner AND company_id = v_co);
  v_master := (SELECT id FROM public.companies WHERE is_master ORDER BY created_at LIMIT 1);
  WITH live AS (
    SELECT qt.id, qt.quote_number, qt.sales_engineer_id AS rep_id, qt.accepted_at,
           public._earnings_for_quote(qt.id, qt.sales_engineer_id) AS e
      FROM public.quotes qt
     WHERE qt.status = 'accepted' AND qt.sales_engineer_id IS NOT NULL
       AND COALESCE(qt.company_id, v_master) = v_co
       AND (qt.sales_engineer_id = v_uid OR COALESCE(qt.company_id, v_master) = ANY(v_cos))
       AND (p_rep_id IS NULL OR qt.sales_engineer_id = p_rep_id)
       AND NOT EXISTS (SELECT 1 FROM public.sales_commission_snapshots s WHERE s.quote_id = qt.id)
     ORDER BY qt.created_at DESC LIMIT 500
  ), r AS (
    SELECT CASE WHEN (e->>'paid_in_full')::boolean THEN 'earned' ELSE 'pipeline' END AS grp, false AS frozen,
           NULL::uuid AS snapshot_id, id AS quote_id, quote_number, rep_id,
           (e->'sales'->>'percent')::numeric AS percent, (e->'sales'->>'items_sell_ex_vat')::numeric AS items_sell_ex_vat,
           (e->'sales'->>'items_cost')::numeric AS items_cost, (e->'sales'->>'items_profit')::numeric AS items_profit,
           (e->'sales'->>'commission')::numeric AS commission, COALESCE((e->'sales'->>'unknown_cost_count')::int,0) AS unknown_cost_count,
           accepted_at, NULL::timestamptz AS earned_at, (e->>'paid_at')::date AS invoice_paid_date, NULL::date AS paid_at
      FROM live WHERE e ? 'sales'
    UNION ALL
    SELECT CASE WHEN s.status = 'paid' THEN 'paid_out' ELSE 'earned' END, true, s.id, s.quote_id,
           COALESCE((SELECT quote_number FROM public.quotes WHERE id = s.quote_id), s.quote_number), s.rep_id,
           s.percent, s.items_sell_ex_vat, s.items_cost, s.items_profit, s.commission, s.unknown_cost_count,
           (SELECT accepted_at FROM public.quotes WHERE id = s.quote_id), s.earned_at, s.invoice_paid_date, s.paid_at
      FROM public.sales_commission_snapshots s
     WHERE s.company_id = v_co AND (s.rep_id = v_uid OR s.company_id = ANY(v_cos)) AND (p_rep_id IS NULL OR s.rep_id = p_rep_id)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(r) || jsonb_build_object('rep_name', (SELECT full_name FROM public.profiles WHERE id = r.rep_id))
           ORDER BY r.grp, COALESCE(r.earned_at, r.accepted_at) DESC NULLS LAST), '[]'::jsonb) INTO v_rows FROM r;
  RETURN jsonb_build_object('api_version', 1, 'user_id', v_uid, 'is_owner', cardinality(v_cos) > 0, 'rows', v_rows);
END $function$;

-- 2. Job page quote summary: no cross-company read for admin/ops/sales engineer
CREATE OR REPLACE FUNCTION public.get_quote_summary(p_quote_id uuid)
 RETURNS TABLE(id uuid, quote_number text, status text, total numeric, customer_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT q.id, q.quote_number::text, q.status::text, q.total, c.name::text AS customer_name
  FROM public.quotes q
  LEFT JOIN public.customers c ON c.id = q.customer_id
  WHERE q.id = p_quote_id AND NOT public.is_field_tech_only(auth.uid()) /*rh1*/
    AND (
      -- 15 Dec 2026: the quote must belong to the caller's company. Admin/ops and sales_engineer no longer
      -- reach across companies (a sales engineer still reads their own CT quotes: same company).
      q.company_id = public.get_user_company_id(auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.jobs j
        JOIN public.assignments a ON a.job_id = j.id
        WHERE j.quote_id = q.id AND a.profile_id = auth.uid()
      )
    )
    AND (
      NOT public.is_sales_rep(auth.uid())
      OR auth.uid() IN (q.sales_engineer_id, q.owner_id, q.created_by)
      OR (q.lead_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = q.lead_id
             AND (l.created_by = auth.uid() OR l.assigned_agent_id = auth.uid())))
    )
  LIMIT 1;
$function$;

-- 3. Jobs access rule: the caller's current company (profile company), not every company they belong to
DROP POLICY IF EXISTS company_sees_own_jobs ON public.jobs;
CREATE POLICY company_sees_own_jobs ON public.jobs FOR ALL TO public
  USING (company_id = (SELECT public.get_user_company_id(auth.uid())));
COMMIT;
