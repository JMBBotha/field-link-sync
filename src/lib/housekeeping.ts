/** "No Open Holes" housekeeping summary. Every list is filtered to the active company. */
import { retentionAttention, retentionExpectedDate } from "@/lib/retentionAttention";
import { johannesburgToday } from "@/lib/projectPaymentLines";
import { invoiceBalance, paidByInvoice, type MoneyPayment } from "@/lib/invoiceMoney";
import { duplicateDocIds, missingFileDocs, unlinkedSupplierDocs, type HousekeepingDoc, type HousekeepingIntake, type HousekeepingLine, type HousekeepingLink } from "@/lib/supplierDocHousekeeping";

export const HOLE_KEYS = [
  "paid_no_job",
  "deposit_no_job",
  "past_scheduled",
  "completed_unpaid",
  "old_drafts",
  "unlinked_docs",
  "dup_or_missing_docs",
  "docs_to_follow",
  "house_invoice_mismatch",
  "paid_orphan_invoice",
  "unallocated_bank",
] as const;
export type HoleKey = (typeof HOLE_KEYS)[number];

export const HOLE_LABELS: Record<HoleKey, string> = {
  paid_no_job: "Accepted quotes paid in full with no linked job",
  deposit_no_job: "Accepted quotes with deposit paid and no job",
  past_scheduled: "Past-date jobs still marked scheduled",
  completed_unpaid: "Completed jobs with no invoice or unpaid balance",
  old_drafts: "Draft invoices older than 30 days",
  unlinked_docs: "Unlinked supplier delivery notes and invoices",
  dup_or_missing_docs: "Duplicate supplier documents and documents missing a file",
  docs_to_follow: "Open documents-to-follow exceptions",
  house_invoice_mismatch: "Project houses with units done and paid but invoice or steps out of line",
  paid_orphan_invoice: "Paid invoices with no linked quote and no linked job",
  unallocated_bank: "Unallocated bank lines",
};

export type HoleItem = {
  id: string;
  title: string;
  detail?: string;
  amount?: number;
  ageDays?: number;
  href: string;
  paid?: boolean;
};

export type HoleBucket = {
  key: HoleKey;
  label: string;
  count: number;
  amount: number;
  items: HoleItem[];
};

export type HousekeepingSummary = {
  companyId: string;
  totalOpen: number;
  buckets: HoleBucket[];
};

export type HkQuote = { id: string; company_id: string; status: string; customer_name?: string | null; quote_number?: string | null; total?: number | null; archived_at?: string | null };
export type HkJob = { id: string; company_id: string; status?: string | null; title?: string | null; quote_id?: string | null; invoice_id?: string | null; scheduled_for?: string | null; completed_at?: string | null };
export type HkInvoice = {
  id: string; company_id: string | null; status?: string | null; grand_total?: number | null; quote_id?: string | null;
  invoice_number?: string | null; created_at?: string | null; archived_at?: string | null; project_house_id?: string | null;
  deposit_amount?: number | null; notes?: string | null;
  expected_retention_date?: string | null; expected_final_date?: string | null; due_date?: string | null; due_date_source?: string | null;
};
export type HkPayment = MoneyPayment & { company_id?: string | null };
export type HkHouse = { id: string; company_id: string; house_no: string; project_id: string };
export type HkStep = { house_id: string; company_id?: string; step_key: string; done: boolean; paid?: boolean };
export type HkException = { id: string; company_id: string; reason: string; resolved_at?: string | null; job_id?: string | null; project_house_id?: string | null };
export type HkBank = { id: string; company_id: string; status: string; amount: number; description?: string | null; txn_date?: string | null };

export type HousekeepingInput = {
  companyId: string;
  now?: Date;
  quotes: HkQuote[];
  jobs: HkJob[];
  invoices: HkInvoice[];
  payments: HkPayment[];
  docs: HousekeepingDoc[];
  links: HousekeepingLink[];
  lines: HousekeepingLine[];
  intakes: HousekeepingIntake[];
  houses: HkHouse[];
  steps: HkStep[];
  exceptions: HkException[];
  bankLines: HkBank[];
};

const DAY = 86_400_000;
const DONE = ["completed", "done", "installed", "complete"];
const ACCEPTED = ["accepted"];

function co<T extends { company_id?: string | null }>(rows: T[], companyId: string): T[] {
  return rows.filter((r) => r.company_id === companyId);
}

function ageDays(iso: string | null | undefined, now: Date): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY));
}

function bucket(key: HoleKey, items: HoleItem[]): HoleBucket {
  return {
    key,
    label: HOLE_LABELS[key],
    count: items.length,
    amount: Math.round(items.reduce((s, i) => s + (Number(i.amount) || 0), 0) * 100) / 100,
    items,
  };
}

function invoicePaid(inv: HkInvoice, paid: Map<string, number>): boolean {
  const st = String(inv.status || "").toLowerCase();
  if (st === "paid") return true;
  return invoiceBalance(inv, paid) <= 0.005 && (Number(inv.grand_total) || 0) > 0;
}

function depositPaid(inv: HkInvoice, paidAmt: number): boolean {
  const dep = Number(inv.deposit_amount) || 0;
  if (dep > 0) return paidAmt + 0.005 >= dep;
  return paidAmt > 0.005 && !invoicePaid(inv, new Map([[inv.id, paidAmt]]));
}

export function buildHousekeepingSummary(input: HousekeepingInput): HousekeepingSummary {
  const companyId = input.companyId;
  const now = input.now || new Date();
  const quotes = co(input.quotes, companyId).filter((q) => !q.archived_at && ACCEPTED.includes(String(q.status || "").toLowerCase()));
  const jobs = co(input.jobs, companyId);
  const invoices = co(input.invoices, companyId).filter((i) => !i.archived_at && !["void", "cancelled"].includes(String(i.status || "").toLowerCase()));
  const payments = input.payments.filter((p) => !p.company_id || p.company_id === companyId);
  const paid = paidByInvoice(payments);
  const jobsByQuote = new Map<string, HkJob[]>();
  for (const j of jobs) {
    if (!j.quote_id) continue;
    jobsByQuote.set(j.quote_id, [...(jobsByQuote.get(j.quote_id) || []), j]);
  }
  const invByQuote = new Map<string, HkInvoice[]>();
  for (const i of invoices) {
    if (!i.quote_id) continue;
    invByQuote.set(i.quote_id, [...(invByQuote.get(i.quote_id) || []), i]);
  }

  const paidNoJob: HoleItem[] = [];
  const depositNoJob: HoleItem[] = [];
  for (const q of quotes) {
    if ((jobsByQuote.get(q.id) || []).length) continue;
    const invs = invByQuote.get(q.id) || [];
    const fully = invs.some((i) => invoicePaid(i, paid));
    const dep = invs.some((i) => depositPaid(i, paid.get(i.id) || 0) && !invoicePaid(i, paid));
    const item: HoleItem = {
      id: q.id,
      title: q.quote_number || q.customer_name || "Quote",
      detail: q.customer_name || undefined,
      amount: Number(q.total) || invs.reduce((s, i) => s + (Number(i.grand_total) || 0), 0),
      href: `/admin/quote-builder?quoteId=${q.id}`,
    };
    if (fully) paidNoJob.push(item);
    else if (dep) depositNoJob.push(item);
  }

  const pastScheduled: HoleItem[] = jobs
    .filter((j) => String(j.status || "").toLowerCase() === "scheduled" && j.scheduled_for && new Date(j.scheduled_for) < now)
    .map((j) => {
      const inv = invoices.find((i) => i.id === j.invoice_id || (j.quote_id && i.quote_id === j.quote_id));
      const isPaid = inv ? invoicePaid(inv, paid) : false;
      return {
        id: j.id,
        title: j.title || "Job",
        detail: isPaid ? "Past date, still scheduled, already paid" : "Past date, still scheduled",
        amount: inv ? Number(inv.grand_total) || 0 : 0,
        ageDays: ageDays(j.scheduled_for, now),
        href: `/admin/jobs/${j.id}`,
        paid: isPaid,
      };
    });

  const completedUnpaid: HoleItem[] = [];
  for (const j of jobs.filter((x) => DONE.includes(String(x.status || "").toLowerCase()) || x.completed_at)) {
    const related = invoices.filter((i) => i.id === j.invoice_id || (j.quote_id && i.quote_id === j.quote_id));
    if (!related.length) {
      completedUnpaid.push({ id: j.id, title: j.title || "Job", detail: "Completed, no invoice", href: `/admin/jobs/${j.id}` });
      continue;
    }
    for (const inv of related) {
      const bal = invoiceBalance(inv, paid);
      if (bal <= 0.005) continue;
      const attention = retentionAttention({
        status: inv.status,
        paid: paid.get(inv.id) || 0,
        total: Number(inv.grand_total) || 0,
        balance: bal,
        depositAmount: inv.deposit_amount,
        notes: inv.notes,
        retentionDate: retentionExpectedDate(inv),
        today: johannesburgToday(now),
        unpaidAfterCompletion: true,
      });
      if (attention.held) continue;
      completedUnpaid.push({
        id: `${j.id}:${inv.id}`,
        title: j.title || inv.invoice_number || "Job",
        detail: attention.overdue && attention.note ? attention.note : `Unpaid balance on ${inv.invoice_number || "invoice"}`,
        amount: bal,
        href: `/admin/jobs/${j.id}`,
      });
    }
  }

  const oldDrafts: HoleItem[] = invoices
    .filter((i) => String(i.status || "").toLowerCase() === "draft" && ageDays(i.created_at, now) > 30)
    .map((i) => ({
      id: i.id,
      title: i.invoice_number || "Draft invoice",
      amount: Number(i.grand_total) || 0,
      ageDays: ageDays(i.created_at, now),
      href: `/admin/invoices/${i.id}`,
    }));

  const unlinked = unlinkedSupplierDocs(input.docs, companyId, input.links, input.lines, input.intakes).map((d) => ({
    id: d.id,
    title: `${d.doc_type} ${d.doc_number || ""}`.trim(),
    detail: d.supplier_name || undefined,
    href: `/admin/supplier-docs?doc=${d.id}&filter=unlinked`,
  }));

  const dups = duplicateDocIds(input.docs, companyId);
  const missing = new Set(missingFileDocs(input.docs, companyId).map((d) => d.id));
  const dupOrMissing: HoleItem[] = co(input.docs, companyId)
    .filter((d) => dups.has(d.id) || missing.has(d.id))
    .map((d) => ({
      id: d.id,
      title: `${d.doc_type} ${d.doc_number || ""}`.trim(),
      detail: [dups.has(d.id) ? "Duplicate number" : null, missing.has(d.id) ? "Missing file" : null].filter(Boolean).join(" · "),
      href: `/admin/supplier-docs?doc=${d.id}`,
    }));

  const docsFollow: HoleItem[] = co(input.exceptions, companyId)
    .filter((e) => e.reason === "docs_to_follow" && !e.resolved_at)
    .map((e) => ({
      id: e.id,
      title: "Documents to follow",
      href: e.job_id ? `/admin/jobs/${e.job_id}` : "/admin/housekeeping",
    }));

  const houseMismatch: HoleItem[] = [];
  for (const h of co(input.houses, companyId)) {
    const steps = input.steps.filter((s) => s.house_id === h.id && (!s.company_id || s.company_id === companyId));
    const unitsDone = steps.some((s) => s.step_key === "units" && s.done);
    const openSteps = steps.filter((s) => !s.done);
    const houseInvs = invoices.filter((i) => i.project_house_id === h.id);
    const paidHouse = houseInvs.some((i) => invoicePaid(i, paid));
    if (unitsDone && paidHouse && !houseInvs.length) {
      houseMismatch.push({ id: h.id, title: `House ${h.house_no}`, detail: "Units done and paid, no linked invoice", href: `/admin/projects/${h.project_id}?house=${h.id}` });
    } else if (unitsDone && !houseInvs.length) {
      houseMismatch.push({ id: h.id, title: `House ${h.house_no}`, detail: "Units done, no linked invoice", href: `/admin/projects/${h.project_id}?house=${h.id}` });
    } else if (houseInvs.length && openSteps.length) {
      houseMismatch.push({ id: `${h.id}:steps`, title: `House ${h.house_no}`, detail: "Invoice linked, steps still open", href: `/admin/projects/${h.project_id}?house=${h.id}` });
    }
  }

  const paidOrphan: HoleItem[] = invoices
    .filter((i) => invoicePaid(i, paid) && !i.quote_id && !jobs.some((j) => j.invoice_id === i.id))
    .map((i) => ({
      id: i.id,
      title: i.invoice_number || "Invoice",
      amount: Number(i.grand_total) || 0,
      href: `/admin/invoices/${i.id}`,
    }));

  const bank: HoleItem[] = co(input.bankLines, companyId)
    .filter((l) => l.status === "new")
    .map((l) => ({
      id: l.id,
      title: l.description || "Bank line",
      amount: Math.abs(Number(l.amount) || 0),
      ageDays: ageDays(l.txn_date, now),
      href: "/admin/bank",
    }));

  const buckets = [
    bucket("paid_no_job", paidNoJob),
    bucket("deposit_no_job", depositNoJob),
    bucket("past_scheduled", pastScheduled),
    bucket("completed_unpaid", completedUnpaid),
    bucket("old_drafts", oldDrafts),
    bucket("unlinked_docs", unlinked),
    bucket("dup_or_missing_docs", dupOrMissing),
    bucket("docs_to_follow", docsFollow),
    bucket("house_invoice_mismatch", houseMismatch),
    bucket("paid_orphan_invoice", paidOrphan),
    bucket("unallocated_bank", bank),
  ];

  return { companyId, totalOpen: buckets.reduce((s, b) => s + b.count, 0), buckets };
}

export function snapshotTrend(rows: Array<{ company_id: string; snapshot_date: string; total_open: number }>, companyId: string) {
  return rows
    .filter((r) => r.company_id === companyId)
    .slice()
    .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
    .map((r) => ({ date: r.snapshot_date, total: r.total_open }));
}
