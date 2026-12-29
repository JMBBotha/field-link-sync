/**
 * "Needs you" queue on Admin Home (Johan approved 29 Dec 2026 "Ok go with good ideas").
 * Pure derivation only: three existing sources, no new business rules.
 *  - Quotes awaiting approval: client self-adjusted quotes waiting for management
 *    (quote_client_revisions status "pending", the same rows QuotesList shows with Approve / Reject).
 *  - Jobs awaiting sign-off: technician completions waiting for the office
 *    (invoice_requests status "pending", the same rows as the Invoice requests card).
 *  - Overdue invoices to chase: open final invoices past their due date
 *    (invoice_due_summary rows with days > 0 that are not waiting on completion, same as the due chips).
 */
import type { DueRow } from "@/lib/invoiceDue";

export type NeedsYouKind = "quote_revision" | "job_signoff" | "invoice_overdue";

export type NeedsYouActionKey =
  | "approve_revision" | "reject_revision"
  | "approve_request"
  | "approve_followup" | "decline_followup" | "send_followup" | "send_reminder"
  | "open";

export type NeedsYouAction = { key: NeedsYouActionKey; label: string; href?: string };

export type NeedsYouItem = {
  id: string;
  kind: NeedsYouKind;
  /** Short category label shown above the title. */
  tag: string;
  title: string;
  detail: string;
  href: string;
  primary: NeedsYouAction;
  secondary: NeedsYouAction;
  ref: {
    revisionId?: string;
    revisionTotal?: number;
    requestId?: string;
    jobId?: string | null;
    invoiceId?: string;
    followupId?: string | null;
  };
  since?: string | null;
};

export type RevisionSource = {
  id: string; quote_id: string; total: number | null; original_total: number | null; created_at?: string | null;
  quote_number?: string | null; customer_name?: string | null; contact_name?: string | null;
};

export type RequestSource = {
  id: string; job_id: string | null; customer_name: string | null; as_quoted: boolean;
  extra_items?: { name: string; qty: number }[] | null; extra_hours?: number | null;
  finished_at?: string | null; created_at?: string | null; technician_name?: string | null;
};

export const needsYouRand = (n: number | null | undefined) =>
  `R\u00a0${Math.round(Number(n) || 0).toLocaleString("en-ZA").replace(/[,\u00a0\u202f ]/g, "\u00a0")}`;

export function revisionItems(rows: RevisionSource[]): NeedsYouItem[] {
  return rows.map((r) => ({
    id: `rev:${r.id}`,
    kind: "quote_revision" as const,
    tag: "Quote awaiting approval",
    title: [r.quote_number, r.customer_name || r.contact_name].filter(Boolean).join(" · ") || "Quote revised by client",
    detail: `Client changed the quote: ${needsYouRand(r.original_total)} → ${needsYouRand(r.total)}`,
    href: `/admin/estimates/${r.quote_id}`,
    primary: { key: "approve_revision" as const, label: "Approve" },
    secondary: { key: "reject_revision" as const, label: "Reject" },
    ref: { revisionId: r.id, revisionTotal: Number(r.total) || 0 },
    since: r.created_at ?? null,
  }));
}

export function requestFlagText(r: Pick<RequestSource, "as_quoted" | "extra_items" | "extra_hours">): string {
  if (r.as_quoted) return "As quoted";
  const parts = [r.extra_items?.length ? "extra materials" : null, r.extra_hours ? "time" : null].filter(Boolean);
  return `Changes: ${parts.join(" and ") || "see note"}`;
}

export function requestItems(rows: RequestSource[]): NeedsYouItem[] {
  return rows.map((r) => ({
    id: `req:${r.id}`,
    kind: "job_signoff" as const,
    tag: "Job awaiting sign-off",
    title: r.customer_name || "Completed job",
    detail: [requestFlagText(r), r.technician_name ? `finished by ${r.technician_name}` : null].filter(Boolean).join(" · "),
    href: r.job_id ? `/admin/jobs/${r.job_id}` : "/admin",
    primary: { key: "approve_request" as const, label: "Sign off" },
    secondary: r.job_id
      ? { key: "open" as const, label: "Open job", href: `/admin/jobs/${r.job_id}` }
      : { key: "open" as const, label: "Open", href: "/admin" },
    ref: { requestId: r.id, jobId: r.job_id },
    since: r.finished_at ?? r.created_at ?? null,
  }));
}

export function overdueItems(rows: DueRow[], isOwner: boolean): NeedsYouItem[] {
  return rows
    .filter((r) => !r.waiting && r.days > 0)
    .sort((a, b) => b.days - a.days)
    .map((r) => {
      const href = `/admin/invoices/${r.invoice_id}`;
      const late = `${r.days} day${r.days === 1 ? "" : "s"} late`;
      let primary: NeedsYouAction;
      let secondary: NeedsYouAction = { key: "open", label: "Open invoice", href };
      if (r.followup_status === "pending" && r.followup_id && isOwner) {
        primary = { key: "approve_followup", label: "Approve reminder" };
        secondary = { key: "decline_followup", label: "Decline" };
      } else if (r.followup_status === "approved" && r.followup_id) {
        primary = { key: "send_followup", label: "Send reminder" };
      } else if (r.step === "plus14" && !r.followup_id) {
        // 14+ days late: the owner phones the client; no more reminder emails are drafted.
        primary = { key: "open", label: "Open invoice", href };
        secondary = { key: "open", label: "Follow-ups", href: "/admin/payment-followups" };
      } else {
        primary = { key: "send_reminder", label: "Send reminder" };
      }
      const state = r.followup_status === "pending" ? " · reminder waiting for approval" : r.followup_status === "approved" ? " · reminder approved, ready to send" : "";
      return {
        id: `inv:${r.invoice_id}`,
        kind: "invoice_overdue" as const,
        tag: "Overdue invoice to chase",
        title: [r.invoice_number, r.customer_name].filter(Boolean).join(" · ") || "Invoice",
        detail: `${needsYouRand(r.amount_due)} outstanding · ${late}${state}`,
        href,
        primary,
        secondary,
        ref: { invoiceId: r.invoice_id, followupId: r.followup_id },
      };
    });
}

export function deriveNeedsYou(input: {
  revisions?: RevisionSource[];
  requests?: RequestSource[];
  due?: DueRow[];
  isOwner?: boolean;
}): NeedsYouItem[] {
  return [
    ...revisionItems(input.revisions || []),
    ...requestItems(input.requests || []),
    ...overdueItems(input.due || [], !!input.isOwner),
  ];
}
