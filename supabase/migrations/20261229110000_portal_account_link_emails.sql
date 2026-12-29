-- "Your account" link in client invoice and quote emails (Johan, 29 Dec 2026 09:46).
-- Reuses the client's existing valid portal token, or creates one with no expiry,
-- the same way the invoice emails already create client tokens.
CREATE OR REPLACE FUNCTION public.portal_account_url(p_customer uuid, p_create boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tok uuid;
BEGIN
  IF p_customer IS NULL THEN RETURN NULL; END IF;
  SELECT token INTO v_tok FROM public.customer_tokens
   WHERE customer_id = p_customer AND (expires_at IS NULL OR expires_at > now())
   ORDER BY created_at DESC LIMIT 1;
  IF v_tok IS NULL AND p_create THEN
    INSERT INTO public.customer_tokens (customer_id) VALUES (p_customer) RETURNING token INTO v_tok;
  END IF;
  IF v_tok IS NULL THEN RETURN NULL; END IF;
  RETURN 'https://field-link-sync.lovable.app/customer/' || v_tok::text;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public.portal_account_url(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- The "Your account" line, styled like the surrounding email. Empty when there is no link.
CREATE OR REPLACE FUNCTION public.portal_account_line(p_url text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE WHEN p_url IS NULL OR p_url = '' THEN '' ELSE
    '<p style="margin:18px 0 4px;font-size:13px;color:#374151;text-align:center;">View all your quotes, invoices and payments: <a href="' || p_url || '" style="color:#0B4FA8;font-weight:700;">Your account</a></p>'
  END
$function$;


CREATE OR REPLACE FUNCTION public.notify_document_sent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_token uuid; v_email text; v_name text; v_company text; v_doc_number text;
  v_total numeric; v_due_now numeric; v_items_html text; v_portal_link text; v_subject text; v_html text;
  v_quote_number text; v_quote_token uuid; v_req_id bigint; v_trigger text;
  v_is_invoice boolean := (TG_TABLE_NAME = 'invoices'); v_acc text;
  v_account_url text;
  v_app_url text := 'https://field-link-sync.lovable.app';
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
BEGIN
  -- inv1b: the invoice builder finalises a NEW invoice as sent and notifies the client itself (as before), so no 2nd email.
  IF v_is_invoice AND COALESCE(current_setting('app.invoice_skip_email', true), '') = 'on' THEN RETURN NEW; END IF;
  SELECT name INTO v_company FROM public.companies WHERE companies.id = NEW.company_id;
  v_company := COALESCE(v_company, '0800-BE-COOL');

  IF TG_TABLE_NAME = 'quotes' THEN
    v_doc_number := COALESCE(NEW.quote_number, 'Quote');
    v_total := COALESCE(NEW.total, 0);
    SELECT COALESCE(NULLIF(trim(c.first_name || ' ' || COALESCE(c.last_name, '')), ''), c.name), c.email
      INTO v_name, v_email FROM public.customers c WHERE c.id = NEW.customer_id;
    IF v_email IS NULL OR v_email = '' THEN
      SELECT l.email, l.customer_name INTO v_email, v_name FROM public.leads l WHERE l.id = NEW.lead_id;
    END IF;
    SELECT string_agg(
      '<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      replace(replace(COALESCE(qi.description, 'Item'), '<', '&lt;'), '>', '&gt;') ||
      '</td><td align="center" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      COALESCE(qi.quantity::text, '1') ||
      '</td><td align="right" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      public.fmt_rand_sql(COALESCE(qi.unit_price, 0) * COALESCE(qi.quantity, 1)) || '</td></tr>', '')
      INTO v_items_html FROM public.quote_items qi WHERE qi.quote_id = NEW.id;
    IF NEW.public_token IS NOT NULL THEN v_portal_link := v_app_url || '/quote/' || NEW.public_token; END IF;
    v_subject := 'Your quote from ' || v_company;
  ELSIF v_is_invoice THEN
    v_doc_number := COALESCE(NEW.invoice_number, 'Invoice');
    v_total := COALESCE(NEW.grand_total, 0);
    v_name := NEW.customer_name;
    v_email := NEW.customer_email;
    IF v_email IS NULL OR v_email = '' THEN
      SELECT c.email INTO v_email FROM public.customers c WHERE c.id = NEW.customer_id;
    END IF;
    IF NEW.quote_id IS NOT NULL THEN
      SELECT quote_number, public_token INTO v_quote_number, v_quote_token FROM public.quotes WHERE id = NEW.quote_id;
      IF v_quote_token IS NOT NULL THEN v_portal_link := v_app_url || '/quote/' || v_quote_token; END IF;
    END IF;
    SELECT string_agg(
      '<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      replace(replace(COALESCE(ii.description, 'Item'), '<', '&lt;'), '>', '&gt;') ||
      '</td><td align="center" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      COALESCE(ii.quantity::text, '1') ||
      '</td><td align="right" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      public.fmt_rand_sql(COALESCE(ii.unit_price, 0) * COALESCE(ii.quantity, 1)) || '</td></tr>', '')
      INTO v_items_html FROM public.invoice_items ii WHERE ii.invoice_id = NEW.id;
    v_subject := 'Invoice ' || v_doc_number || ' from ' || v_company || ' — ' || CASE WHEN COALESCE((to_jsonb(NEW)->>'deposit_amount')::numeric,0) > 0 AND (to_jsonb(NEW)->>'deposit_amount')::numeric < v_total THEN 'deposit ' || public.fmt_rand_sql((to_jsonb(NEW)->>'deposit_amount')::numeric) || ' due' ELSE public.fmt_rand_sql(v_total) || ' due' END;
    v_trigger := COALESCE(NULLIF(current_setting('app.invoice_send_trigger', true), ''), 'status_sent');
  ELSE
    RETURN NEW;
  END IF;

  IF v_email IS NULL OR trim(v_email) = '' THEN
    IF v_is_invoice THEN
      INSERT INTO public.email_events (email_id, event_type, recipient_email, quote_number, event_data)
      VALUES (gen_random_uuid()::text, 'invoice_email_skipped_no_email', '', v_quote_number,
        jsonb_build_object('invoice_id', NEW.id, 'invoice_number', NEW.invoice_number, 'trigger', v_trigger));
    END IF;
    RETURN NEW;
  END IF;

  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN
    IF v_is_invoice THEN
      INSERT INTO public.email_events (email_id, event_type, recipient_email, quote_number, event_data)
      VALUES (gen_random_uuid()::text, 'invoice_email_skipped_not_configured', v_email, v_quote_number,
        jsonb_build_object('invoice_id', NEW.id, 'invoice_number', NEW.invoice_number, 'trigger', v_trigger));
    END IF;
    RETURN NEW;
  END IF;

  v_due_now := CASE WHEN v_is_invoice THEN public.invoice_due_now(NEW.id) ELSE v_total END;
  v_account_url := public.portal_account_url(NEW.customer_id, true);

  v_html := '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>'
    || '<body style="margin:0;padding:0;background-color:#eef3f9;font-family:Arial,sans-serif;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">'
    || '<tr><td style="background-color:#0B4FA8;background-image:linear-gradient(90deg,#0B4FA8,#1AA7EC);padding:24px 32px;text-align:center;">' || COALESCE((SELECT '<div data-logo style="display:inline-block;background:#ffffff;border-radius:10px;padding:8px 14px;margin:0 0 10px;"><img src="' || replace(cp.logo_url,'"','%22') || '" alt="' || v_company || '" height="44" style="display:block;height:44px;max-width:200px;border:0;"></div>' FROM public.company_profiles cp WHERE cp.company_id = NEW.company_id AND cp.archived_at IS NULL AND cp.logo_url ~ '^https://' ORDER BY cp.is_default DESC, cp.created_at LIMIT 1), CASE WHEN v_company ILIKE 'massair%' THEN '<img data-logo-fallback src="https://field-link-sync.lovable.app/email/logo-white.png" alt="' || v_company || '" height="48" style="display:block;margin:0 auto 10px;height:48px;max-width:220px;border:0;">' ELSE '' END) || '<h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;">' || v_company || '</h1>'
    || '<p style="margin:4px 0 0;font-size:11px;color:rgba(255,255,255,0.85);letter-spacing:1px;text-transform:uppercase;">' || (CASE WHEN v_is_invoice THEN 'Invoice ' ELSE '' END) || v_doc_number || '</p></td></tr>'
    || '<tr><td style="background-color:#F7941D;height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>'
    || '<tr><td style="padding:28px 32px;">'
    || '<p style="margin:0 0 16px;font-size:15px;color:#111827;">Dear <strong>' || replace(replace(COALESCE(v_name, 'Valued Customer'), '<', '&lt;'), '>', '&gt;') || '</strong>,</p>'
    || CASE WHEN v_is_invoice THEN
         '<p style="margin:0 0 20px;font-size:14px;color:#374151;">Thank you for accepting' || COALESCE(' quote ' || v_quote_number, ' our quote') || '. Please find invoice <strong>' || v_doc_number || '</strong> for <strong>' || public.fmt_rand_sql(v_total) || '</strong> below.</p>'
       ELSE '' END
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">'
    || '<tr><th align="left" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Item</th>'
    || '<th align="center" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Qty</th>'
    || '<th align="right" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Amount</th></tr>'
    || COALESCE(v_items_html, '<tr><td colspan="3" style="padding:8px 12px;font-size:14px;color:#6b7280;">See attached details</td></tr>')
    || '</table>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;margin-bottom:24px;">'
    || '<tr><td style="padding:16px 20px;"><p style="margin:0;font-size:12px;color:#6b7280;text-transform:uppercase;">' || (CASE WHEN v_is_invoice AND v_due_now + 0.01 < v_total THEN 'Amount due now (incl. VAT)' WHEN v_is_invoice THEN 'Amount due (incl. VAT)' ELSE 'Total (incl. VAT)' END) || '</p>'
    || '<p style="margin:4px 0 0;font-size:22px;font-weight:800;color:#0B4FA8;">' || public.fmt_rand_sql(v_due_now) || '</p>'
    || CASE WHEN v_is_invoice AND v_due_now + 0.01 < v_total THEN
         '<p style="margin:6px 0 0;font-size:13px;color:#374151;">Invoice total ' || public.fmt_rand_sql(v_total) || '. ' || public.fmt_rand_sql(greatest(v_total - v_due_now, 0)) || ' is due later, on completion.</p>'
       ELSE '' END
    || '</td></tr></table>'
    || CASE WHEN v_is_invoice THEN
         '<p style="margin:0 0 20px;font-size:13px;color:#6b7280;">Please use ' || v_doc_number || ' as your EFT reference.</p>'
       ELSE '' END
    || CASE WHEN v_portal_link IS NOT NULL THEN
         '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 16px;"><tr><td style="background-color:#F7941D;border-radius:8px;">'
         || '<a href="' || v_portal_link || '" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#0B4FA8;text-decoration:none;">'
         || (CASE WHEN v_is_invoice THEN 'View &amp; Pay Your Invoice' ELSE 'View &amp; Accept Your Quote' END) || '</a></td></tr></table>'
         || '<p style="margin:0 0 8px;font-size:12px;color:#6b7280;word-break:break-all;">Or open this link: <a href="' || v_portal_link || '" style="color:#0B4FA8;">' || v_portal_link || '</a></p>'
       ELSE '' END
    || public.portal_account_line(v_account_url)
    || '<p style="margin:16px 0 0;font-size:12px;color:#9ca3af;">You are receiving this email because ' || v_company || ' prepared this document for you. If you did not expect it, please ignore it or contact us.</p>'
    || '</td></tr></table></td></tr></table></body></html>';

  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-webhook-token', v_token::text),
    body := jsonb_build_object('to', v_email, 'subject', v_subject, 'html', v_html,
      'signature_mode', 'person',
      'sender_user_id', COALESCE(to_jsonb(NEW)->>'sales_engineer_id', to_jsonb(NEW)->>'agent_id', to_jsonb(NEW)->>'created_by', auth.uid()::text))
  ) INTO v_req_id;

  IF v_is_invoice THEN
    INSERT INTO public.email_events (email_id, event_type, recipient_email, quote_number, event_data)
    VALUES (COALESCE('net:' || v_req_id::text, gen_random_uuid()::text), 'invoice_email_queued', v_email, v_quote_number,
      jsonb_build_object('invoice_id', NEW.id, 'invoice_number', NEW.invoice_number, 'net_request_id', v_req_id, 'trigger', v_trigger));
    -- acc1: every client invoice email also goes to the company's accounts mailbox (own company, no fallback).
    SELECT NULLIF(btrim(accounts_email), '') INTO v_acc FROM public.companies WHERE companies.id = NEW.company_id;
    IF v_acc IS NOT NULL AND lower(v_acc) IS DISTINCT FROM lower(btrim(v_email)) THEN
      SELECT net.http_post(url := v_fn_url,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-webhook-token', v_token::text),
        body := jsonb_build_object('to', v_acc, 'subject', '[Copy] ' || v_subject, 'html', v_html, 'signature_mode', 'person',
          'sender_user_id', COALESCE(to_jsonb(NEW)->>'sales_engineer_id', to_jsonb(NEW)->>'agent_id', to_jsonb(NEW)->>'created_by', auth.uid()::text))
      ) INTO v_req_id;
      INSERT INTO public.email_events (email_id, event_type, recipient_email, quote_number, event_data)
      VALUES (COALESCE('net:' || v_req_id::text, gen_random_uuid()::text), 'invoice_email_accounts_copy', v_acc, v_quote_number,
        jsonb_build_object('invoice_id', NEW.id, 'invoice_number', NEW.invoice_number, 'net_request_id', v_req_id, 'client_to', v_email));
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.invoice_email_preview(p_invoice_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv public.invoices%ROWTYPE; v_acc text;
  v_account_url text;
  v_token uuid; v_email text; v_name text; v_company text; v_doc_number text;
  v_total numeric; v_items_html text; v_portal_link text; v_subject text; v_html text;
  v_quote_number text; v_quote_token uuid; v_req_id bigint; v_trigger text;
  v_is_invoice boolean := true;
  v_app_url text := 'https://field-link-sync.lovable.app';
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id;
  IF v_inv.id IS NULL OR auth.uid() IS NULL OR public.is_field_tech_only(auth.uid()) OR v_inv.company_id IS DISTINCT FROM public.caller_company_id() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
  IF public.is_sales_rep(auth.uid()) AND v_inv.agent_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Not your invoice' USING ERRCODE='42501'; END IF;
  -- inv1b: the invoice builder finalises a v_inv invoice as sent and notifies the client itself (as before), so no 2nd email.
  
  SELECT name INTO v_company FROM public.companies WHERE companies.id = v_inv.company_id;
  v_company := COALESCE(v_company, '0800-BE-COOL');

  IF true THEN
    v_doc_number := COALESCE(v_inv.invoice_number, 'Invoice');
    v_total := COALESCE(v_inv.grand_total, 0);
    v_name := v_inv.customer_name;
    v_email := v_inv.customer_email;
    IF v_email IS NULL OR v_email = '' THEN
      SELECT c.email INTO v_email FROM public.customers c WHERE c.id = v_inv.customer_id;
    END IF;
    IF v_inv.quote_id IS NOT NULL THEN
      SELECT quote_number, public_token INTO v_quote_number, v_quote_token FROM public.quotes WHERE id = v_inv.quote_id;
      IF v_quote_token IS NOT NULL THEN v_portal_link := v_app_url || '/quote/' || v_quote_token; END IF;
    END IF;
    SELECT string_agg(
      '<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      replace(replace(COALESCE(ii.description, 'Item'), '<', '&lt;'), '>', '&gt;') ||
      '</td><td align="center" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      COALESCE(ii.quantity::text, '1') ||
      '</td><td align="right" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">' ||
      public.fmt_rand_sql(COALESCE(ii.unit_price, 0) * COALESCE(ii.quantity, 1)) || '</td></tr>', '')
      INTO v_items_html FROM public.invoice_items ii WHERE ii.invoice_id = v_inv.id;
    v_subject := 'Invoice ' || v_doc_number || ' from ' || v_company || ' — ' || CASE WHEN COALESCE((to_jsonb(v_inv)->>'deposit_amount')::numeric,0) > 0 AND (to_jsonb(v_inv)->>'deposit_amount')::numeric < v_total THEN 'deposit ' || public.fmt_rand_sql((to_jsonb(v_inv)->>'deposit_amount')::numeric) || ' due' ELSE public.fmt_rand_sql(v_total) || ' due' END;
    v_trigger := COALESCE(NULLIF(current_setting('app.invoice_send_trigger', true), ''), 'status_sent');
  END IF;

  v_account_url := public.portal_account_url(v_inv.customer_id, true);
  v_html := '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>'
    || '<body style="margin:0;padding:0;background-color:#eef3f9;font-family:Arial,sans-serif;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">'
    || '<tr><td style="background-color:#0B4FA8;background-image:linear-gradient(90deg,#0B4FA8,#1AA7EC);padding:24px 32px;text-align:center;">' || COALESCE((SELECT '<div data-logo style="display:inline-block;background:#ffffff;border-radius:10px;padding:8px 14px;margin:0 0 10px;"><img src="' || replace(cp.logo_url,'"','%22') || '" alt="' || v_company || '" height="44" style="display:block;height:44px;max-width:200px;border:0;"></div>' FROM public.company_profiles cp WHERE cp.company_id = v_inv.company_id AND cp.archived_at IS NULL AND cp.logo_url ~ '^https://' ORDER BY cp.is_default DESC, cp.created_at LIMIT 1), CASE WHEN v_company ILIKE 'massair%' THEN '<img data-logo-fallback src="https://field-link-sync.lovable.app/email/logo-white.png" alt="' || v_company || '" height="48" style="display:block;margin:0 auto 10px;height:48px;max-width:220px;border:0;">' ELSE '' END) || '<h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;">' || v_company || '</h1>'
    || '<p style="margin:4px 0 0;font-size:11px;color:rgba(255,255,255,0.85);letter-spacing:1px;text-transform:uppercase;">' || (CASE WHEN v_is_invoice THEN 'Invoice ' ELSE '' END) || v_doc_number || '</p></td></tr>'
    || '<tr><td style="background-color:#F7941D;height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>'
    || '<tr><td style="padding:28px 32px;">'
    || '<p style="margin:0 0 16px;font-size:15px;color:#111827;">Dear <strong>' || replace(replace(COALESCE(v_name, 'Valued Customer'), '<', '&lt;'), '>', '&gt;') || '</strong>,</p>'
    || CASE WHEN v_is_invoice THEN
         '<p style="margin:0 0 20px;font-size:14px;color:#374151;">Thank you for accepting' || COALESCE(' quote ' || v_quote_number, ' our quote') || '. Please find invoice <strong>' || v_doc_number || '</strong> for <strong>' || public.fmt_rand_sql(v_total) || '</strong> below.</p>'
       ELSE '' END
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">'
    || '<tr><th align="left" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Item</th>'
    || '<th align="center" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Qty</th>'
    || '<th align="right" style="padding:8px 12px;border-bottom:2px solid #0B4FA8;font-size:12px;color:#6b7280;text-transform:uppercase;">Amount</th></tr>'
    || COALESCE(v_items_html, '<tr><td colspan="3" style="padding:8px 12px;font-size:14px;color:#6b7280;">See attached details</td></tr>')
    || '</table>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;margin-bottom:24px;">'
    || '<tr><td style="padding:16px 20px;"><p style="margin:0;font-size:12px;color:#6b7280;text-transform:uppercase;">' || (CASE WHEN v_is_invoice THEN 'Amount due (incl. VAT)' ELSE 'Total (incl. VAT)' END) || '</p>'
    || '<p style="margin:4px 0 0;font-size:22px;font-weight:800;color:#0B4FA8;">' || public.fmt_rand_sql(v_total) || '</p></td></tr></table>'
    || CASE WHEN v_is_invoice AND COALESCE((to_jsonb(v_inv)->>'deposit_amount')::numeric,0) > 0 AND (to_jsonb(v_inv)->>'deposit_amount')::numeric < v_total THEN
         '<p style="margin:0 0 20px;font-size:15px;color:#111827;"><strong>Deposit due now: ' || public.fmt_rand_sql((to_jsonb(v_inv)->>'deposit_amount')::numeric) || '</strong><br/><span style="font-size:13px;color:#6b7280;">Balance of ' || public.fmt_rand_sql(v_total - (to_jsonb(v_inv)->>'deposit_amount')::numeric) || ' payable on completion. Please use ' || v_doc_number || ' as your EFT reference.</span></p>'
       ELSE '' END
    || CASE WHEN v_portal_link IS NOT NULL THEN
         '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 16px;"><tr><td style="background-color:#F7941D;border-radius:8px;">'
         || '<a href="' || v_portal_link || '" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#0B4FA8;text-decoration:none;">'
         || (CASE WHEN v_is_invoice THEN 'View &amp; Pay Your Invoice' ELSE 'View &amp; Accept Your Quote' END) || '</a></td></tr></table>'
         || '<p style="margin:0 0 8px;font-size:12px;color:#6b7280;word-break:break-all;">Or open this link: <a href="' || v_portal_link || '" style="color:#0B4FA8;">' || v_portal_link || '</a></p>'
       ELSE '' END
    || public.portal_account_line(v_account_url)
    || '<p style="margin:16px 0 0;font-size:12px;color:#9ca3af;">You are receiving this email because ' || v_company || ' prepared this document for you. If you did not expect it, please ignore it or contact us.</p>'
    || '</td></tr></table></td></tr></table></body></html>';

  SELECT NULLIF(btrim(accounts_email), '') INTO v_acc FROM public.companies WHERE companies.id = v_inv.company_id;
  RETURN jsonb_build_object('to', NULLIF(btrim(COALESCE(v_email,'')),''), 'accounts_copy', v_acc, 'subject', v_subject, 'html', v_html);
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_invoices_email(p_ids uuid[], p_to text DEFAULT NULL::text, p_mode text DEFAULT 'preview'::text, p_attachment jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_seen uuid[] := '{}';
  v_included uuid[] := '{}';
  v_excluded jsonb := '[]'::jsonb;
  v_customer uuid;
  v_company uuid;
  v_company_name text;
  v_mismatch boolean := false;
  inv public.invoices%ROWTYPE;
  v_block text;
  v_owner boolean;
  v_admin boolean;
  v_rep boolean;
  v_office boolean;
  v_to text;
  v_subject text;
  v_html text;
  v_rows text := '';
  v_numbers text := '';
  v_list jsonb := '[]'::jsonb;
  v_due numeric;
  v_link text;
  v_tok uuid;
  v_num text;
  v_app_url text := 'https://field-link-sync.lovable.app';
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
  v_token uuid;
  v_req bigint;
  v_from_email text;
  v_from_name text;
  v_legal text;
  v_prof_email text;
  v_reason text;
  v_account_url text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_mode NOT IN ('preview', 'send') THEN RAISE EXCEPTION 'Unknown mode'; END IF;
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Select at least two invoices for the same client.', 'excluded', '[]'::jsonb, 'invoices', '[]'::jsonb);
  END IF;
  IF cardinality(p_ids) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Choose 20 or fewer invoices.', 'excluded', '[]'::jsonb, 'invoices', '[]'::jsonb);
  END IF;

  FOREACH v_id IN ARRAY p_ids LOOP
    IF v_id = ANY (v_seen) THEN CONTINUE; END IF;
    v_seen := v_seen || v_id;
    SELECT * INTO inv FROM public.invoices WHERE id = v_id;
    IF inv.id IS NULL OR inv.company_id IS DISTINCT FROM public.get_user_company_id(v_uid) THEN
      RAISE EXCEPTION 'Invoice not found';
    END IF;
    v_owner := coalesce(public.is_company_owner(v_uid, inv.company_id), false);
    v_admin := public.has_role(v_uid, 'admin') OR EXISTS (
      SELECT 1 FROM public.company_members WHERE user_id = v_uid AND company_id = inv.company_id AND role = 'admin');
    v_rep := public.is_sales_rep(v_uid);
    v_office := public.has_role(v_uid, 'dispatcher') AND NOT v_rep;
    IF NOT (v_owner OR v_admin OR v_office OR (v_rep AND coalesce(public.rep_can_see_invoice(v_uid, inv.id), false))) THEN
      RAISE EXCEPTION 'You are not allowed to send this invoice';
    END IF;

    IF inv.customer_id IS NOT NULL THEN
      IF v_customer IS NULL THEN v_customer := inv.customer_id;
      ELSIF v_customer IS DISTINCT FROM inv.customer_id THEN v_mismatch := true;
      END IF;
    END IF;
    IF v_company IS NULL THEN v_company := inv.company_id;
    ELSIF v_company IS DISTINCT FROM inv.company_id THEN RAISE EXCEPTION 'Invoice not found'; END IF;

    v_block := NULL;
    IF lower(coalesce(inv.status, '')) IN ('void', 'cancelled') THEN
      v_block := coalesce(inv.invoice_number, 'Invoice') || ' is ' || lower(inv.status) || ' and was left out.';
    ELSIF inv.customer_id IS NULL THEN
      v_block := coalesce(inv.invoice_number, 'Invoice') || ' is not linked to a client.';
    ELSIF lower(coalesce(inv.status, '')) = 'draft' AND (
      coalesce(inv.grand_total, 0) <= 0
      OR EXISTS (
        SELECT 1 FROM public.invoice_items ii
         WHERE ii.invoice_id = inv.id
           AND coalesce(ii.line_type, '') <> 'deposit'
           AND coalesce(ii.quantity, 1) <> 0
           AND coalesce(ii.unit_price, 0) <= 0
      )
      OR (
        NOT EXISTS (SELECT 1 FROM public.invoice_items ii WHERE ii.invoice_id = inv.id)
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(coalesce(inv.line_items, '[]'::jsonb)) el
           WHERE coalesce(el->>'line_type', '') <> 'deposit'
             AND coalesce(CASE WHEN coalesce(el->>'quantity', '') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (el->>'quantity')::numeric ELSE 1 END, 1) <> 0
             AND (el ? 'unit_price' OR el ? 'rate' OR el ? 'description' OR el ? 'line_name')
             AND coalesce(CASE WHEN coalesce(el->>'unit_price', el->>'rate', '') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN coalesce(el->>'unit_price', el->>'rate')::numeric END, 0) <= 0
        )
      )
    ) THEN
      v_block := coalesce(inv.invoice_number, 'Invoice') || ' is a draft with R0. Enter a price before sending it.';
    END IF;

    IF v_block IS NOT NULL THEN
      v_excluded := v_excluded || jsonb_build_object('id', inv.id, 'invoice_number', inv.invoice_number, 'reason', v_block);
    ELSE
      v_included := v_included || inv.id;
    END IF;
  END LOOP;

  IF v_mismatch THEN RAISE EXCEPTION 'All selected invoices must be for the same client.'; END IF;

  IF cardinality(v_included) < 2 THEN
    v_reason := coalesce((SELECT string_agg(e->>'reason', ' ') FROM jsonb_array_elements(v_excluded) e), '') ||
      CASE WHEN v_excluded <> '[]'::jsonb THEN ' ' ELSE '' END ||
      'Select at least two invoices for the same client.';
    RETURN jsonb_build_object('ok', false, 'reason', btrim(v_reason), 'excluded', v_excluded, 'invoices', '[]'::jsonb);
  END IF;

  SELECT coalesce(nullif(btrim(name), ''), 'Field Lynk') INTO v_company_name FROM public.companies WHERE id = v_company;
  v_company_name := regexp_replace(coalesce(v_company_name, 'Field Lynk'), '\s*Ind\.?\s*CC', ' (Pty) Ltd', 'gi');
  SELECT nullif(btrim(email), ''), nullif(btrim(legal_name), '')
    INTO v_prof_email, v_legal
    FROM public.company_profiles
   WHERE company_id = v_company AND archived_at IS NULL
   ORDER BY is_default DESC, created_at
   LIMIT 1;
  v_from_name := coalesce(v_legal, v_company_name);
  v_from_name := regexp_replace(v_from_name, '\s*Ind\.?\s*CC', ' (Pty) Ltd', 'gi');
  v_from_email := lower(btrim(coalesce(v_prof_email, '')));
  IF v_from_email !~ '^[^@\s]+@0800becool\.co\.za$' THEN v_from_email := NULL; END IF;

  SELECT token INTO v_tok FROM public.customer_tokens
   WHERE customer_id = v_customer AND (expires_at IS NULL OR expires_at > now())
   ORDER BY created_at DESC LIMIT 1;
  IF v_tok IS NULL THEN
    INSERT INTO public.customer_tokens (customer_id) VALUES (v_customer) RETURNING token INTO v_tok;
  END IF;

  FOREACH v_id IN ARRAY v_included LOOP
    SELECT * INTO inv FROM public.invoices WHERE id = v_id;
    v_due := round(coalesce(public.invoice_due_now(inv.id), 0), 2);
    v_num := replace(replace(replace(coalesce(inv.invoice_number, 'Invoice'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
    v_link := v_app_url || '/customer/' || v_tok::text || '/invoice/' || inv.id::text;
    v_numbers := v_numbers || CASE WHEN v_numbers = '' THEN '' ELSE ', ' END || coalesce(inv.invoice_number, 'Invoice');
    v_rows := v_rows || '<p style="margin:0 0 14px;"><strong>' || v_num || '</strong><br>Amount ' || public.fmt_rand_sql(coalesce(inv.grand_total, 0))
      || '<br>Amount due ' || public.fmt_rand_sql(v_due)
      || '<br><a href="' || v_link || '">Open ' || v_num || '</a></p>';
    v_list := v_list || jsonb_build_object(
      'id', inv.id, 'invoice_number', inv.invoice_number,
      'amount', coalesce(inv.grand_total, 0), 'amount_due', v_due, 'link', v_link, 'status', inv.status);
  END LOOP;

  v_subject := 'Invoices ' || v_numbers || ' from ' || v_company_name;
  v_to := lower(btrim(coalesce(nullif(btrim(p_to), ''),
    (SELECT customer_email FROM public.invoices WHERE id = v_included[1]),
    (SELECT email FROM public.customers WHERE id = v_customer))));

  v_html := '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>'
    || '<body style="margin:0;padding:0;background:#eef3f9;font-family:Arial,sans-serif;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;">'
    || '<tr><td style="background:#3D9BEB;padding:22px 28px;"><h1 style="margin:0;font-size:20px;color:#ffffff;">' || replace(replace(replace(v_company_name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</h1>'
    || '<p style="margin:4px 0 0;font-size:12px;color:#ffffff;">Your invoices</p></td></tr>'
    || '<tr><td style="padding:24px 28px;font-size:14px;color:#111827;line-height:1.5;">'
    || '<p style="margin:0 0 14px;">Here are ' || cardinality(v_included) || ' invoices from ' || replace(replace(replace(v_company_name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '.</p>'
    || v_rows
    || '<p style="margin:8px 0 0;">Pay by EFT and use the invoice number as your reference. The invoices are attached as one PDF.</p>'
    || public.portal_account_line(CASE WHEN v_tok IS NOT NULL THEN 'https://field-link-sync.lovable.app/customer/' || v_tok::text END)
    || '</td></tr></table></td></tr></table></body></html>';

  IF v_to IS NULL OR v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    IF p_mode = 'preview' THEN
      RETURN jsonb_build_object('ok', true, 'to', coalesce(v_to, ''), 'subject', v_subject, 'html', v_html,
        'excluded', v_excluded, 'invoices', v_list, 'from_email', v_from_email, 'from_name', v_from_name,
        'needs_email', true);
    END IF;
    RAISE EXCEPTION 'No valid email address for this client';
  END IF;

  IF p_mode = 'preview' THEN
    RETURN jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'html', v_html,
      'excluded', v_excluded, 'invoices', v_list, 'from_email', v_from_email, 'from_name', v_from_name,
      'attachment_name', coalesce(p_attachment->>'filename', ''));
  END IF;

  IF NOT public.is_company_writable(v_company) THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'company_archived');
  END IF;
  IF p_attachment IS NULL OR coalesce(btrim(p_attachment->>'filename'), '') = '' OR coalesce(p_attachment->>'content', '') = '' THEN
    RAISE EXCEPTION 'The invoice PDF was not attached';
  END IF;
  IF right(lower(p_attachment->>'filename'), 4) <> '.pdf' THEN
    RAISE EXCEPTION 'The invoice attachment must be a PDF';
  END IF;
  IF length(p_attachment->>'content') > 12000000 THEN
    RAISE EXCEPTION 'The combined invoice PDF is too large to email';
  END IF;

  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN RAISE EXCEPTION 'Email is not set up'; END IF;

  -- One client email for the whole set. app.invoice_skip_email stops the per-invoice trigger from sending again.
  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-webhook-token', v_token::text),
    body := jsonb_strip_nulls(jsonb_build_object(
      'to', v_to,
      'subject', v_subject,
      'html', v_html,
      'signature_mode', 'person',
      'sender_user_id', v_uid::text,
      'company_id', v_company,
      'from_email', v_from_email,
      'from_name', v_from_name,
      'file_attachments', jsonb_build_array(jsonb_build_object('filename', p_attachment->>'filename', 'content', p_attachment->>'content'))
    ))
  ) INTO v_req;

  PERFORM set_config('app.invoice_skip_email', 'on', true);
  FOREACH v_id IN ARRAY v_included LOOP
    SELECT * INTO inv FROM public.invoices WHERE id = v_id FOR UPDATE;
    UPDATE public.invoices SET
      status = CASE WHEN lower(coalesce(status, '')) = 'draft' THEN 'sent' ELSE status END,
      sent_at = COALESCE(sent_at, now()),
      sent_by = COALESCE(sent_by, v_uid),
      sent_method = COALESCE(NULLIF(btrim(sent_method), ''), 'email'),
      updated_at = now()
    WHERE id = v_id;
    INSERT INTO public.email_events (email_id, event_type, recipient_email, event_data)
    VALUES ('net:' || v_req::text, 'invoice_email_queued', v_to,
      jsonb_build_object('invoice_id', v_id, 'invoice_number', inv.invoice_number, 'net_request_id', v_req, 'trigger', 'bulk_email', 'with', v_numbers, 'to', v_to));
    INSERT INTO public.audit_log (action, company_id, record_id, table_name, user_id, new_data)
    VALUES ('update', v_company, v_id, 'invoices', v_uid,
      jsonb_build_object('event', 'invoice_emailed', 'channel', 'email', 'to', v_to, 'subject', v_subject, 'with', v_numbers, 'net_request_id', v_req));
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req,
    'sent_at', now(), 'email_count', 1, 'invoices', v_list, 'excluded', v_excluded);
END
$function$;

CREATE OR REPLACE FUNCTION public.send_final_invoice_email(p_invoice uuid, p_to text DEFAULT NULL::text, p_mode text DEFAULT 'preview'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid(); inv public.invoices%ROWTYPE;
  v_paid numeric; v_bal numeric; v_to text; v_name text; v_subject text; v_html text; v_terms text;
  v_tok uuid; v_link text; v_token uuid; v_req bigint; v_log jsonb; v_snap jsonb; v_legal text; v_acc text;
  v_app_url text := 'https://field-link-sync.lovable.app';
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
  v_layout jsonb; v_logo text; v_phone text; v_due text; v_lines jsonb;
  v_owner boolean; v_admin boolean; v_rep boolean; v_office boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_mode NOT IN ('preview','send','test') THEN RAISE EXCEPTION 'Unknown mode'; END IF;
  SELECT * INTO inv FROM invoices WHERE id = p_invoice;
  IF inv.id IS NULL OR inv.company_id IS DISTINCT FROM public.get_user_company_id(v_uid) THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  v_owner := coalesce(public.is_company_owner(v_uid, inv.company_id), false);
  v_admin := public.has_role(v_uid, 'admin') OR EXISTS (SELECT 1 FROM company_members WHERE user_id = v_uid AND company_id = inv.company_id AND role = 'admin');
  v_rep := public.is_sales_rep(v_uid);
  v_office := public.has_role(v_uid, 'dispatcher') AND NOT v_rep;
  IF NOT (v_owner OR v_admin OR v_office OR (v_rep AND coalesce(public.rep_can_see_invoice(v_uid, p_invoice), false))) THEN
    RAISE EXCEPTION 'You are not allowed to send this invoice'; END IF;
  IF inv.status IN ('draft','void','cancelled') THEN RAISE EXCEPTION 'Invoice is %', inv.status; END IF;
  IF p_mode IN ('send', 'test') AND NOT public.is_company_writable(inv.company_id) THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'company_archived');
  END IF;

  SELECT coalesce(sum(amount),0) INTO v_paid FROM payments WHERE invoice_id = inv.id AND status = 'paid';
  v_bal := greatest(round(coalesce(inv.grand_total,0) - v_paid, 2), 0);
  v_to := lower(btrim(coalesce(nullif(btrim(p_to),''), inv.customer_email, (SELECT email FROM customers WHERE id = inv.customer_id))));
  IF v_to IS NULL OR v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'No valid email address for this client'; END IF;
  v_name := replace(replace(coalesce(nullif(btrim(inv.customer_name),''), 'Valued Customer'),'<','&lt;'),'>','&gt;');
  v_snap := coalesce(inv.profile_snapshot, '{}'::jsonb);
  v_legal := coalesce(nullif(v_snap->>'legal_name',''), 'Massair CT (Pty) Ltd');
  v_terms := replace(replace(replace(coalesce(v_snap->>'terms_text',''),'&','&amp;'),'<','&lt;'),'>','&gt;');
  -- Never Ind CC, never the old 0800 number as text (Johan).
  v_legal := regexp_replace(v_legal, '\s*Ind\.?\s*CC', ' (Pty) Ltd', 'gi');
  v_terms := regexp_replace(regexp_replace(v_terms, '\s*Ind\.?\s*CC', ' (Pty) Ltd', 'gi'), '0800[\s-]*232[\s-]*665', '', 'g');
  v_terms := replace(v_terms, E'\n', '<br/>');
  v_subject := 'Final invoice ' || coalesce(inv.invoice_number,'') || ' - balance ' || public.fmt_rand_sql(v_bal);
  IF p_mode = 'test' THEN v_subject := '[TEST] ' || v_subject; END IF;

  IF p_mode <> 'preview' AND inv.customer_id IS NOT NULL THEN
    SELECT token INTO v_tok FROM customer_tokens WHERE customer_id = inv.customer_id AND (expires_at IS NULL OR expires_at > now()) ORDER BY created_at DESC LIMIT 1;
    IF v_tok IS NULL THEN INSERT INTO customer_tokens (customer_id) VALUES (inv.customer_id) RETURNING token INTO v_tok; END IF;
  END IF;
  v_link := CASE WHEN v_tok IS NOT NULL THEN v_app_url || '/customer/' || v_tok || '/invoice/' || inv.id
                 WHEN p_mode = 'preview' THEN v_app_url || '/customer/…/invoice/' || inv.id END;

  v_html := '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>'
    || '<body style="margin:0;padding:0;background-color:#eef3f9;font-family:Arial,sans-serif;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;">'
    || '<tr><td style="background:#0B4FA8;padding:22px 28px;text-align:center;"><h1 style="margin:0;font-size:20px;color:#ffffff;">' || v_legal || '</h1>'
    || '<p style="margin:4px 0 0;font-size:11px;color:#dbeafe;letter-spacing:1px;text-transform:uppercase;">Final invoice ' || coalesce(inv.invoice_number,'') || '</p></td></tr>'
    || '<tr><td style="background:#F7941D;height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>'
    || '<tr><td style="padding:24px 28px;">'
    || '<p style="margin:0 0 14px;font-size:15px;color:#111827;">Dear <strong>' || v_name || '</strong>,</p>'
    || '<p style="margin:0 0 18px;font-size:14px;color:#374151;">Thank you, the work is done. Here is the final invoice <strong>' || coalesce(inv.invoice_number,'') || '</strong> for the balance.</p>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;margin-bottom:18px;"><tr><td style="padding:16px 20px;">'
    || '<p style="margin:0;font-size:12px;color:#6b7280;text-transform:uppercase;">Balance due (incl. VAT)</p>'
    || '<p style="margin:4px 0 0;font-size:26px;font-weight:800;color:#0B4FA8;">' || public.fmt_rand_sql(v_bal) || '</p>'
    || CASE WHEN inv.due_date IS NOT NULL THEN '<p style="margin:4px 0 0;font-size:14px;color:#111827;">Due ' || to_char(inv.due_date, 'FMDD FMMonth YYYY') || '</p>' ELSE '' END
    || '<p style="margin:6px 0 0;font-size:12px;color:#6b7280;">Invoice total ' || public.fmt_rand_sql(coalesce(inv.grand_total,0)) || ' · already paid ' || public.fmt_rand_sql(v_paid) || '</p></td></tr></table>'
    || CASE WHEN v_link IS NOT NULL THEN '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 12px;"><tr><td style="background:#F7941D;border-radius:8px;"><a href="' || v_link || '" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#0B4FA8;text-decoration:none;">View &amp; pay your invoice</a></td></tr></table>'
      || '<p style="margin:0 0 16px;font-size:12px;color:#6b7280;word-break:break-all;">Or open: <a href="' || v_link || '" style="color:#0B4FA8;">' || v_link || '</a></p>' ELSE '' END
    || '<p style="margin:0 0 6px;font-size:14px;color:#111827;"><strong>Pay by EFT</strong> · use <strong>' || coalesce(inv.invoice_number,'') || '</strong> as the reference</p>'
    || '<p style="margin:0 0 16px;font-size:13px;color:#374151;line-height:1.6;">' || v_legal
    || coalesce('<br/>' || nullif(v_snap->>'bank_name',''), '') || coalesce(' · Acc ' || nullif(v_snap->>'account_number',''), '')
    || coalesce(' · Branch ' || nullif(v_snap->>'branch_code',''), '') || coalesce(' · ' || nullif(v_snap->>'account_type',''), '')
    || coalesce('<br/>VAT ' || nullif(v_snap->>'vat_number',''), '') || '</p>'
    || public.portal_account_line(public.portal_account_url(inv.customer_id, true))
    || CASE WHEN v_terms <> '' THEN '<p style="margin:0 0 4px;font-size:12px;color:#6b7280;text-transform:uppercase;">Terms</p><p style="margin:0 0 12px;font-size:12px;color:#6b7280;line-height:1.5;">' || v_terms || '</p>' ELSE '' END
    || '</td></tr></table></td></tr></table></body></html>';

  -- Shared layout payload (V8 blue header + white Massair logo from the public https /email folder).
  SELECT CASE WHEN v_legal ~* '^massair ct' THEN v_app_url || '/email/logo-white.png' ELSE nullif(cp.logo_url,'') END,
         nullif(regexp_replace(coalesce(nullif(v_snap->>'phone',''), cp.phone, ''), '0800[\s-]*232[\s-]*665', '', 'g'),'')
    INTO v_logo, v_phone
    FROM (SELECT 1) x LEFT JOIN LATERAL (SELECT logo_url, phone FROM company_profiles WHERE company_id = inv.company_id AND archived_at IS NULL ORDER BY is_default DESC, created_at LIMIT 1) cp ON true;
  IF v_phone IS NULL AND v_legal ~* '^massair ct' THEN v_phone := '(021) 802-2889'; END IF;
  v_due := CASE WHEN inv.due_date IS NOT NULL THEN to_char(inv.due_date, 'FMDD FMMonth YYYY') END;
  v_lines := jsonb_build_array(v_legal,
    concat_ws(' · ', nullif(v_snap->>'bank_name',''), 'Acc ' || nullif(v_snap->>'account_number',''), 'Branch ' || nullif(v_snap->>'branch_code',''), nullif(v_snap->>'account_type','')),
    'Reference: ' || coalesce(inv.invoice_number,''));
  v_layout := jsonb_build_object('template','final_invoice', 'title', v_subject, 'kicker', 'Your final invoice is ready',
    'greeting_name', inv.customer_name,
    'brand', jsonb_build_object('name', v_legal, 'logoUrl', v_logo, 'logoOnColour', v_legal ~* '^massair ct',
      'topParts', jsonb_build_array(v_legal, 'VAT ' || nullif(v_snap->>'vat_number',''), 'Tel ' || v_phone, nullif(v_snap->>'email',''))),
    'data', jsonb_build_object('invoiceNumber', inv.invoice_number, 'dueDate', v_due,
      'total', public.fmt_rand_sql(coalesce(inv.grand_total,0)), 'paid', public.fmt_rand_sql(v_paid), 'balance', public.fmt_rand_sql(v_bal),
      'link', v_link, 'accountLink', public.portal_account_url(inv.customer_id, true), 'companyLines', v_lines, 'termsHtml', nullif(v_terms,'')));
  v_layout := jsonb_strip_nulls(v_layout);

  IF p_mode = 'preview' THEN
    RETURN jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'html', v_html, 'layout', v_layout, 'balance', v_bal, 'final_sent_at', inv.final_sent_at, 'final_sent_channel', inv.final_sent_channel);
  END IF;

  IF p_mode = 'send' AND inv.final_sent_at IS NOT NULL AND inv.final_sent_at > now() - interval '10 minutes' THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'final_sent_at', inv.final_sent_at, 'to', v_to);
  END IF;

  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN RAISE EXCEPTION 'Email is not set up'; END IF;
  SELECT net.http_post(url := v_fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-email-webhook-token', v_token::text),
    body := jsonb_build_object('to', v_to, 'subject', v_subject, 'html', v_html, 'layout', v_layout, 'signature_mode', 'person', 'sender_user_id', v_uid::text, 'company_id', inv.company_id)
  ) INTO v_req;
  INSERT INTO public.email_events (email_id, event_type, recipient_email, event_data)
  VALUES ('net:' || v_req::text, CASE WHEN p_mode = 'test' THEN 'final_invoice_email_test' ELSE 'final_invoice_email_queued' END, v_to,
    jsonb_build_object('invoice_id', inv.id, 'invoice_number', inv.invoice_number, 'net_request_id', v_req, 'by', v_uid, 'balance', v_bal));

  IF p_mode = 'test' THEN
    RETURN jsonb_build_object('ok', true, 'test', true, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req, 'sent_at', now());
  END IF;

  v_log := public.log_final_invoice_send(inv.id, 'email', 'confirmed', 'Emailed to ' || v_to);
  SELECT nullif(btrim(accounts_email),'') INTO v_acc FROM companies WHERE id = inv.company_id;
  IF v_acc IS NOT NULL AND lower(v_acc) <> v_to THEN
    PERFORM net.http_post(url := v_fn_url,
      headers := jsonb_build_object('Content-Type','application/json','x-email-webhook-token', v_token::text),
      body := jsonb_build_object('to', v_acc, 'subject', '[Copy] ' || v_subject, 'html', v_html, 'layout', v_layout, 'signature_mode', 'person', 'sender_user_id', v_uid::text, 'company_id', inv.company_id));
  END IF;
  RETURN jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req, 'final_sent_at', coalesce(v_log->>'final_sent_at', now()::text), 'channel', 'email');
END $function$;

CREATE OR REPLACE FUNCTION public.send_invoice_reminder(p_invoice uuid, p_mode text DEFAULT 'preview'::text, p_to text DEFAULT NULL::text, p_html text DEFAULT NULL::text, p_subject text DEFAULT NULL::text, p_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); inv public.invoices; v_admin boolean; v_pre jsonb; v_layout jsonb;
  v_subject text; v_msg text; v_to text; v_token uuid; v_req bigint; v_tok uuid; v_due date; v_amt numeric; v_company text; v_late boolean;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if p_mode not in ('preview','send') then raise exception 'Unknown mode'; end if;
  select * into inv from public.invoices where id = p_invoice;
  if inv.id is null or inv.company_id is distinct from public.get_user_company_id(v_uid) then raise exception 'Invoice not found'; end if;
  v_admin := coalesce(public.is_company_owner(v_uid, inv.company_id), false) or public.has_role(v_uid, 'admin') or public._pf_owner(inv.company_id)
             or exists (select 1 from company_members where user_id = v_uid and company_id = inv.company_id and role = 'admin');
  if not v_admin then raise exception 'Only an admin can send payment reminders' using errcode = '42501'; end if;
  v_amt := public._pf_amount_due(p_invoice);
  if lower(coalesce(inv.status,'')) in ('paid','void','cancelled') or v_amt <= 0 then raise exception 'This invoice is paid or void, so nothing was sent.'; end if;
  v_due := public._inv_due_eff(p_invoice);
  if v_due is null then raise exception 'Not due yet: the balance is due on completion of the job.'; end if;
  v_late := v_due < (now() at time zone 'Africa/Johannesburg')::date;
  select name into v_company from public.companies where id = inv.company_id;
  v_subject := coalesce(nullif(btrim(p_subject),''), case when v_late then format('Friendly reminder: invoice %s is overdue', inv.invoice_number)
                 else format('Friendly reminder: invoice %s', inv.invoice_number) end);
  v_msg := coalesce(nullif(btrim(p_message),''), format(case when v_late
    then E'Hi %1$s,\n\nJust a friendly reminder that R%3$s is still outstanding on invoice %2$s, which was due on %4$s. If you have already paid, thank you, and please send us the proof of payment so we can update our records.\n\nYou can pay by EFT using the banking details below, or use the button to view and pay the invoice online.\n\nKind regards,\n%5$s'
    else E'Hi %1$s,\n\nJust a friendly reminder that R%3$s is outstanding on invoice %2$s, due on %4$s. If you have already paid, thank you, and please send us the proof of payment so we can update our records.\n\nYou can pay by EFT using the banking details below, or use the button to view and pay the invoice online.\n\nKind regards,\n%5$s' end,
    coalesce(nullif(btrim(split_part(coalesce(inv.customer_name,''),' ',1)),''),'there'), coalesce(inv.invoice_number,''), to_char(v_amt,'FM999G999G990D00'), to_char(v_due,'FMDD FMMonth YYYY'), coalesce(v_company,'the team')));
  v_pre := public.send_final_invoice_email(p_invoice, nullif(btrim(p_to),''), 'preview');
  v_to := v_pre->>'to';
  v_layout := (v_pre->'layout') || jsonb_build_object('template', 'payment_reminder', 'title', v_subject, 'kicker', 'Payment reminder')
              || jsonb_build_object('data', (v_pre->'layout'->'data') || jsonb_build_object('message', v_msg, 'dueDate', to_char(v_due, 'FMDD FMMonth YYYY') || case when v_late then ' (overdue)' else '' end));
  if p_mode = 'preview' then
    return jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'message', v_msg, 'layout', v_layout, 'overdue', v_late);
  end if;
  if p_html is null or length(p_html) < 200 or p_html !~* 'payment reminder' then raise exception 'Open the preview first, then press Send'; end if;
  if inv.customer_id is not null then
    select token into v_tok from customer_tokens where customer_id = inv.customer_id and (expires_at is null or expires_at > now()) order by created_at desc limit 1;
    if v_tok is null then insert into customer_tokens (customer_id) values (inv.customer_id) returning token into v_tok; end if;
    p_html := replace(p_html, 'https://field-link-sync.lovable.app/customer/…/invoice/', 'https://field-link-sync.lovable.app/customer/' || v_tok::text || '/invoice/');
  end if;
  select email_webhook_token into v_token from public.app_webhook_config where id = 1;
  if v_token is null then raise exception 'Email is not set up'; end if;
  select net.http_post(url := v_fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-email-webhook-token', v_token::text),
    body := jsonb_build_object('to', v_to, 'subject', v_subject, 'html', p_html, 'signature_mode', 'reminder', 'sender_user_id', v_uid::text, 'company_id', inv.company_id)) into v_req;
  insert into public.email_events (email_id, event_type, recipient_email, event_data)
  values ('net:' || v_req::text, 'payment_reminder_queued', v_to, jsonb_build_object('invoice_id', inv.id, 'invoice_number', inv.invoice_number, 'source', 'manual', 'net_request_id', v_req, 'by', v_uid));
  insert into audit_log (action, company_id, record_id, table_name, user_id, old_data, new_data)
  values ('update', inv.company_id, inv.id, 'invoices', v_uid, null, jsonb_build_object('event', 'payment_reminder_sent', 'source', 'manual', 'to', v_to, 'subject', v_subject, 'net_request_id', v_req));
  return jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req, 'sent_at', now());
end $function$;

CREATE OR REPLACE FUNCTION public.send_payment_reminder(p_followup uuid, p_mode text DEFAULT 'preview'::text, p_html text DEFAULT NULL::text, p_subject text DEFAULT NULL::text, p_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); f public.payment_followups; inv public.invoices; v_admin boolean; v_pre jsonb; v_layout jsonb;
  v_subject text; v_msg text; v_to text; v_token uuid; v_req bigint; v_tok uuid;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if p_mode not in ('preview','send') then raise exception 'Unknown mode'; end if;
  select * into f from public.payment_followups where id = p_followup for update;
  if f.id is null or f.company_id is distinct from public.get_user_company_id(v_uid) then raise exception 'Reminder not found'; end if;
  v_admin := coalesce(public.is_company_owner(v_uid, f.company_id), false) or public.has_role(v_uid, 'admin') or public._pf_owner(f.company_id)
             or exists (select 1 from company_members where user_id = v_uid and company_id = f.company_id and role = 'admin');
  if not v_admin then raise exception 'Only an admin can send payment reminders' using errcode = '42501'; end if;
  select * into inv from public.invoices where id = f.invoice_id;
  if lower(coalesce(inv.status,'')) in ('paid','void','cancelled') or public._pf_amount_due(f.invoice_id) <= 0 then
    update public.payment_followups set status = 'cancelled', decision_note = 'invoice paid or void' where id = f.id and status in ('pending','approved');
    raise exception 'This invoice is paid or void, so nothing was sent.';
  end if;
  if f.status not in ('pending','approved') then raise exception 'This reminder is already %', f.status; end if;
  if public._inv_due_eff(f.invoice_id) is null then raise exception 'Not due yet: the balance is due on completion of the job. Decline this old reminder.'; end if;
  v_subject := coalesce(nullif(btrim(p_subject),''), f.subject, 'Payment reminder: invoice ' || coalesce(f.invoice_number,''));
  v_msg := coalesce(nullif(btrim(p_message),''), f.approved_message, f.proposed_message, '');
  v_pre := public.send_final_invoice_email(f.invoice_id, null, 'preview');
  v_to := v_pre->>'to';
  v_layout := (v_pre->'layout') || jsonb_build_object('template', 'payment_reminder', 'title', v_subject, 'kicker', 'Payment reminder')
              || jsonb_build_object('data', (v_pre->'layout'->'data') || jsonb_build_object('message', v_msg, 'dueDate', to_char(coalesce(f.due_date, public._inv_due_eff(f.invoice_id)), 'FMDD FMMonth YYYY')));
  if p_mode = 'preview' then
    return jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'message', v_msg, 'layout', v_layout, 'step', f.step, 'status', f.status);
  end if;
  if p_html is null or length(p_html) < 200 or p_html !~* 'payment reminder' then raise exception 'Open the preview first, then press Send'; end if;
  -- Real link for the client (preview shows a placeholder).
  if inv.customer_id is not null then
    select token into v_tok from customer_tokens where customer_id = inv.customer_id and (expires_at is null or expires_at > now()) order by created_at desc limit 1;
    if v_tok is null then insert into customer_tokens (customer_id) values (inv.customer_id) returning token into v_tok; end if;
    p_html := replace(p_html, 'https://field-link-sync.lovable.app/customer/…/invoice/', 'https://field-link-sync.lovable.app/customer/' || v_tok::text || '/invoice/');
  end if;
  select email_webhook_token into v_token from public.app_webhook_config where id = 1;
  if v_token is null then raise exception 'Email is not set up'; end if;
  select net.http_post(url := v_fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-email-webhook-token', v_token::text),
    body := jsonb_build_object('to', v_to, 'subject', v_subject, 'html', p_html, 'signature_mode', 'reminder', 'sender_user_id', v_uid::text, 'company_id', f.company_id)) into v_req;
  update public.payment_followups set status = 'sent', sent_at = now(), sent_by = v_uid, channel = 'email', subject = v_subject,
    approved_message = v_msg, decided_by = coalesce(decided_by, v_uid), decided_at = coalesce(decided_at, now()) where id = f.id;
  insert into public.email_events (email_id, event_type, recipient_email, event_data)
  values ('net:' || v_req::text, 'payment_reminder_queued', v_to, jsonb_build_object('invoice_id', f.invoice_id, 'invoice_number', f.invoice_number, 'followup_id', f.id, 'step', f.step, 'net_request_id', v_req, 'by', v_uid));
  insert into audit_log (action, company_id, record_id, table_name, user_id, old_data, new_data)
  values ('update', f.company_id, f.invoice_id, 'invoices', v_uid, null, jsonb_build_object('event', 'payment_reminder_sent', 'followup_id', f.id, 'step', f.step, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req));
  return jsonb_build_object('ok', true, 'to', v_to, 'subject', v_subject, 'net_request_id', v_req, 'sent_at', now());
end $function$;

