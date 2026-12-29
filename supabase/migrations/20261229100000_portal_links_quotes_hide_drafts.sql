-- Customer portal links (29 Dec 2026): hide unsent draft invoices, add the client's own quotes,
-- and stop signed-in users of another company fetching a client's portal link.

CREATE OR REPLACE FUNCTION public.get_customer_portal_data(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_cid uuid;
BEGIN
  SELECT customer_id INTO v_cid FROM public.customer_tokens
   WHERE token = p_token AND (expires_at IS NULL OR expires_at > now());
  IF v_cid IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'customer', (SELECT jsonb_build_object('id', c.id, 'name', c.name, 'email', c.email, 'phone', c.phone, 'address', c.address)
                   FROM public.customers c WHERE c.id = v_cid),
    'jobs', COALESCE((SELECT jsonb_agg(j ORDER BY j.created_at DESC) FROM (
              SELECT l.id, l.service_type, l.status, l.lead_status, l.created_at, l.completed_at, l.scheduled_date,
                     l.customer_address, l.assigned_agent_id, p.full_name AS agent_name
                FROM public.leads l LEFT JOIN public.profiles p ON p.id = l.assigned_agent_id
               WHERE l.customer_id = v_cid AND l.deleted_at IS NULL
               ORDER BY l.created_at DESC LIMIT 20) j), '[]'::jsonb),
    'invoices', COALESCE((SELECT jsonb_agg(i ORDER BY i.created_at DESC) FROM (
              SELECT inv.id, inv.invoice_number, inv.lead_id, inv.status, inv.grand_total, inv.due_date, inv.created_at,
                     public.invoice_amount_paid(inv.id) AS amount_paid, q.public_token AS quote_token
                FROM public.invoices inv LEFT JOIN public.quotes q ON q.id = inv.quote_id
               WHERE inv.customer_id = v_cid AND inv.archived_at IS NULL /*archive-gaps*/
                 AND coalesce(inv.status,'') NOT IN ('cancelled','void','canceled','draft')) i), '[]'::jsonb),
    'quotes', COALESCE((SELECT jsonb_agg(qq ORDER BY qq.created_at DESC) FROM (
              SELECT q.id, q.quote_number, q.status, q.total, q.created_at, q.sent_at, q.valid_until,
                     q.public_token, q.reference_text
                FROM public.quotes q
               WHERE q.customer_id = v_cid AND q.archived_at IS NULL
                 AND q.superseded_by IS NULL
                 AND q.public_token IS NOT NULL
                 AND (q.sent_at IS NOT NULL OR q.status IN ('sent','viewed','accepted','declined','option_not_chosen'))
                 AND coalesce(q.status,'') <> 'draft') qq), '[]'::jsonb),
    'payments', COALESCE((SELECT jsonb_agg(pm ORDER BY pm.payment_date DESC) FROM (
              SELECT py.id, py.amount, py.payment_date, py.method, py.status, inv.invoice_number
                FROM public.payments py JOIN public.invoices inv ON inv.id = py.invoice_id
               WHERE inv.customer_id = v_cid AND py.status IN ('paid','succeeded','completed')) pm), '[]'::jsonb)
  );
END $function$;

REVOKE ALL ON FUNCTION public.get_customer_portal_data(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_portal_data(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_or_create_customer_token(p_customer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_token UUID;
  v_company uuid;
BEGIN
  -- Signed-in callers may only fetch links for clients of their own company.
  -- Server-side callers (no signed-in user, e.g. invoice emails) are unchanged.
  IF auth.uid() IS NOT NULL THEN
    SELECT company_id INTO v_company FROM public.customers WHERE id = p_customer_id;
    IF v_company IS NULL OR v_company IS DISTINCT FROM public.caller_company_id() THEN
      RAISE EXCEPTION 'Not your company' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT token INTO v_token
  FROM public.customer_tokens
  WHERE customer_id = p_customer_id
    AND (expires_at IS NULL OR expires_at > now())
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_token IS NULL THEN
    INSERT INTO public.customer_tokens (customer_id, expires_at)
    VALUES (p_customer_id, now() + interval '90 days')
    RETURNING token INTO v_token;
  END IF;

  RETURN v_token;
END;
$function$;
