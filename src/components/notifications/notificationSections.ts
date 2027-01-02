/** Bell sections (Johan 14 Dec 2026 06:49): open notifications shown in labelled groups instead of one mixed list.
 *  Every type lands in exactly one section; anything unknown goes to "Other". */
export type SectionKey = "walda" | "leads" | "quotes" | "invoices" | "jobs" | "catalogue" | "other";

export const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "walda", label: "WALDA – needs your OK" },
  { key: "leads", label: "New leads & calls" },
  { key: "quotes", label: "Quotes to send & follow up" },
  { key: "invoices", label: "Invoices to follow up" },
  { key: "jobs", label: "Jobs" },
  { key: "catalogue", label: "Unit cards & catalogue" },
  { key: "other", label: "Other" },
];

/** How many items a section shows before "Show all N". */
export const SECTION_PREVIEW = 3;

export interface Sectionable { type: string; title?: string | null; metadata?: Record<string, any> | null }

const LEAD_TYPES = new Set([
  "new_lead", "lead_assigned", "no_agents_available", "call_logged", "call_admin_followup",
  "request_alert", "request_offer", "request_offer_unclaimed", "request_offer_accepted", "request_offer_escalated",
  "appointment_reschedule_request", "appointment_cancellation_request", "whatsapp_customer_message",
]);
const QUOTE_TYPES = new Set([
  "quote_status_change", "quote_email_failed", "quote_accepted_client", "quote_accepted_handover", "quote_accepted_send_invoice",
]);
const INVOICE_TYPES = new Set([
  "invoice_paid", "invoice_ready", "invoice_ready_to_send", "invoice_final_sent", "invoice_send_blocked", "deposit_paid", "payment_followup",
]);
const JOB_TYPES = new Set([
  "job_schedule", "job_status_change", "job_watchdog", "entity_update", "assignment_created", "assignment_accepted",
  "assignment_started", "assignment_completed", "assignment_rejected", "job_cancelled", "job_unscheduled",
  "job_day_request", "job_type_change", "job_type_change_decided", "install_offer", "install_offer_taken", "install_offer_unclaimed", "pre_visit_brief",
]);
const CATALOGUE_TYPES = new Set(["unit_content_draft", "special_ending"]);

export function sectionOf(n: Sectionable): SectionKey {
  const t = (n.type || "").toLowerCase();
  const entity = String(n.metadata?.entity || "").toLowerCase();
  const title = (n.title || "").toLowerCase();
  if (t === "bot_proposal" || t.startsWith("bot_")) return "walda";
  if (t === "sales_nudge") {
    // Follow-up nudges carry what they are about.
    if (entity === "invoice" || (!entity && title.includes("invoice"))) return "invoices";
    if (entity === "quote" || (!entity && title.includes("quote"))) return "quotes";
    return "leads"; // hot lead waiting / overdue / 30 min
  }
  if (LEAD_TYPES.has(t) || t.startsWith("lead_") || t.startsWith("request_")) return "leads";
  if (INVOICE_TYPES.has(t) || t.startsWith("invoice_") || t.includes("payment")) return "invoices";
  if (QUOTE_TYPES.has(t) || t.startsWith("quote_")) return "quotes";
  if (JOB_TYPES.has(t) || t.startsWith("job_") || t.startsWith("assignment_") || t.startsWith("install_offer")) return "jobs";
  if (CATALOGUE_TYPES.has(t) || t.startsWith("unit_content") || t.startsWith("special_")) return "catalogue";
  return "other";
}

export interface BellSection<T> { key: SectionKey; label: string; items: T[] }

/** Non-empty sections in priority order; items keep their incoming (newest-first) order. */
export function groupIntoSections<T extends Sectionable>(list: T[]): BellSection<T>[] {
  const by = new Map<SectionKey, T[]>();
  for (const n of list) {
    const k = sectionOf(n);
    const arr = by.get(k);
    if (arr) arr.push(n); else by.set(k, [n]);
  }
  return SECTIONS.filter((s) => (by.get(s.key)?.length || 0) > 0).map((s) => ({ ...s, items: by.get(s.key)! }));
}
