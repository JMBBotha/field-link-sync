-- Wrap per-row auth.uid()/role helper calls in (SELECT ...) so Postgres evaluates them once per query, not once per row.
-- Same logic, same results. Applies to quotes and quote_items policies only.
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
ALTER POLICY "Authenticated users can manage standalone quote items" ON public.quote_items
  USING (((( SELECT auth.uid() ) IS NOT NULL) AND (quote_id IS NULL)))
  WITH CHECK (((( SELECT auth.uid() ) IS NOT NULL) AND (quote_id IS NULL)));
ALTER POLICY "Linked rep reads admin quote items" ON public.quote_items
  USING (((( SELECT my_linked_admin() ) IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (q.company_id = ( SELECT caller_company_id() )) AND (((( SELECT my_linked_admin() ) = q.sales_engineer_id) OR (( SELECT my_linked_admin() ) = q.owner_id)) OR (( SELECT my_linked_admin() ) = q.created_by)))))));
ALTER POLICY "Linked rep writes admin quote items" ON public.quote_items
  USING (((( SELECT my_linked_admin() ) IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (q.company_id = ( SELECT caller_company_id() )) AND (((( SELECT my_linked_admin() ) = q.sales_engineer_id) OR (( SELECT my_linked_admin() ) = q.owner_id)) OR (( SELECT my_linked_admin() ) = q.created_by)))))))
  WITH CHECK (((( SELECT my_linked_admin() ) IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (q.company_id = ( SELECT caller_company_id() )) AND (((( SELECT my_linked_admin() ) = q.sales_engineer_id) OR (( SELECT my_linked_admin() ) = q.owner_id)) OR (( SELECT my_linked_admin() ) = q.created_by)))))));
ALTER POLICY "Scoped delete of quote items" ON public.quote_items
  USING ((EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (( SELECT has_role(auth.uid(), 'admin'::app_role) ) OR (q.sales_engineer_id = ( SELECT auth.uid() )) OR (q.owner_id = ( SELECT auth.uid() )) OR (q.created_by = ( SELECT auth.uid() )) OR ((q.company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT is_office_staff(auth.uid()) )))))));
ALTER POLICY "Scoped insert of quote items" ON public.quote_items
  WITH CHECK ((EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (( SELECT has_role(auth.uid(), 'admin'::app_role) ) OR (q.sales_engineer_id = ( SELECT auth.uid() )) OR (q.owner_id = ( SELECT auth.uid() )) OR (q.created_by = ( SELECT auth.uid() )) OR ((q.company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT is_office_staff(auth.uid()) )))))));
ALTER POLICY "Scoped read of quote items" ON public.quote_items
  USING ((EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (( SELECT has_role(auth.uid(), 'admin'::app_role) ) OR (q.sales_engineer_id = ( SELECT auth.uid() )) OR (q.owner_id = ( SELECT auth.uid() )) OR (q.created_by = ( SELECT auth.uid() )) OR ((q.company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT is_office_staff(auth.uid()) )))))));
ALTER POLICY "Scoped update of quote items" ON public.quote_items
  USING ((EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (( SELECT has_role(auth.uid(), 'admin'::app_role) ) OR (q.sales_engineer_id = ( SELECT auth.uid() )) OR (q.owner_id = ( SELECT auth.uid() )) OR (q.created_by = ( SELECT auth.uid() )) OR ((q.company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT is_office_staff(auth.uid()) )))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (( SELECT has_role(auth.uid(), 'admin'::app_role) ) OR (q.sales_engineer_id = ( SELECT auth.uid() )) OR (q.owner_id = ( SELECT auth.uid() )) OR (q.created_by = ( SELECT auth.uid() )) OR ((q.company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT is_office_staff(auth.uid()) )))))));
ALTER POLICY "sp_line_delete_open_quotes" ON public.quote_items
  USING ((( SELECT fl_can_delete(auth.uid()) ) OR (quote_id IS NULL) OR (EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_items.quote_id) AND (q.status = ANY (ARRAY['draft'::text, 'sent'::text, 'viewed'::text])))))));
ALTER POLICY "Tenant admins can delete quotes" ON public.quotes
  USING (((company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ( SELECT has_role(auth.uid(), 'admin'::app_role) )));
ALTER POLICY "Tenant users can create quotes" ON public.quotes
  WITH CHECK ((company_id = ( SELECT get_user_company_id(auth.uid()) )));
ALTER POLICY "Tenant users can update quotes" ON public.quotes
  USING (((company_id = ( SELECT get_user_company_id(auth.uid()) )) AND ((sales_engineer_id = ( SELECT auth.uid() )) OR ( SELECT has_role(auth.uid(), 'admin'::app_role) ))));
ALTER POLICY "p4_company_scope" ON public.quotes
  USING ((p4_co_ok(company_id) OR (created_by = ( SELECT auth.uid() ))))
  WITH CHECK (p4_co_ok(company_id));
ALTER POLICY "quotes_select_policy" ON public.quotes
  USING (((company_id = ( SELECT get_user_company_id(auth.uid()) )) AND (( SELECT is_ops_user(auth.uid()) ) OR (sales_engineer_id = ( SELECT auth.uid() )) OR (EXISTS ( SELECT 1
   FROM (jobs j
     JOIN assignments a ON ((a.job_id = j.id)))
  WHERE ((j.quote_id = quotes.id) AND (a.profile_id = ( SELECT auth.uid() ))))) OR (EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.quote_id = quotes.id) AND (j.created_by = ( SELECT auth.uid() ))))) OR (EXISTS ( SELECT 1
   FROM offers o
  WHERE ((o.lead_id = quotes.lead_id) AND (o.staff_id = ( SELECT auth.uid() )) AND (o.status = 'accepted'::text)))))));
ALTER POLICY "rh_rep_scope" ON public.quotes
  USING (((NOT ( SELECT is_sales_rep(auth.uid()) AS is_sales_rep)) OR (sales_engineer_id = ( SELECT auth.uid() )) OR (owner_id = ( SELECT auth.uid() )) OR (created_by = ( SELECT auth.uid() )) OR ((lead_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM leads l
  WHERE ((l.id = quotes.lead_id) AND ((l.created_by = ( SELECT auth.uid() )) OR (l.assigned_agent_id = ( SELECT auth.uid() ))))))) OR ((customer_id IS NOT NULL) AND fl_rep_owns_customer(( SELECT auth.uid() ), customer_id, company_id))));
ALTER POLICY "sp_no_staff_delete" ON public.quotes
  USING (( SELECT fl_can_delete(auth.uid()) ));
COMMIT;
