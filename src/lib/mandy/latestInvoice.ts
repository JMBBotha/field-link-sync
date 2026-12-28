import { supabase } from "@/integrations/supabase/client";

/** Same default sort as the Invoices list: newest created_at first. */
export const INVOICES_LIST_DEFAULT_SORT = { column: "created_at", ascending: false } as const;

export function latestInvoiceQuery(opts: { sent?: boolean } = {}) {
  let q = supabase
    .from("invoices")
    .select("id, invoice_number, customer_name, created_at, sent_at")
    .is("archived_at", null);
  if (opts.sent) {
    q = q.not("sent_at", "is", null).order("sent_at", { ascending: false, nullsFirst: false });
  } else {
    q = q.order(INVOICES_LIST_DEFAULT_SORT.column, { ascending: INVOICES_LIST_DEFAULT_SORT.ascending });
  }
  return q.limit(1);
}

export function latestJobQuery() {
  return supabase
    .from("jobs")
    .select("id, title, status, scheduled_for, created_at")
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(1);
}

export function latestClientQuery() {
  return supabase
    .from("customers")
    .select("id, name, company_name, updated_at, created_at")
    .order("updated_at", { ascending: false, nullsFirst: false })
    .limit(1);
}
