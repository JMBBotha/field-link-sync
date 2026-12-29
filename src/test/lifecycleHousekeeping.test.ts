import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  completionBlockedByUnitDocs, evaluateUnitDocGate, jobNeedsUnitDocs, houseStepNeedsUnitDocs,
} from "@/lib/unitDocGate";
import {
  PAID_IN_FULL_PROMPT, invoiceIsPaidInFull, paidInFullOpenSteps, shouldPromptPaidInFull, reviewRequiresConfirm,
} from "@/lib/paidInFullReview";
import {
  canPairDocs, duplicateDocGroups, isUnlinkedSupplierDoc, missingFileDocs, suggestDocMatches, suggestDocPairing, unlinkedSupplierDocs,
} from "@/lib/supplierDocHousekeeping";
import { buildHousekeepingSummary, snapshotTrend } from "@/lib/housekeeping";

const CT = "ct-company";
const IND = "ind-company";

describe("Phase 1: paid-in-full review prompt", () => {
  const invoice = { id: "inv1", company_id: CT, status: "paid", grand_total: 10000, quote_id: "q1", customer_id: "c1", invoice_number: "INV-1" };
  const payments = [{ amount: 10000, status: "paid" }];

  it("never silently closes: prompt copy and confirm-only review", () => {
    expect(PAID_IN_FULL_PROMPT).toBe("Paid in full — can all steps be marked done?");
    expect(reviewRequiresConfirm()).toBe(true);
    const host = readFileSync("src/components/lifecycle/PaidInFullReviewHost.tsx", "utf8");
    expect(host).toContain("Yes, review steps");
    expect(host).toContain("Not yet");
    expect(host).toContain("Later");
    expect(host).toContain("Nothing is marked done until you review and confirm");
  });

  it("prompts when paid in full and the job is still scheduled", () => {
    const ctx = {
      companyId: CT, invoice, payments,
      quote: { id: "q1", company_id: CT, status: "accepted", customer_id: "c1" },
      jobs: [{ id: "j1", company_id: CT, status: "scheduled", title: "Install", quote_id: "q1", scheduled_for: "2026-12-01" }],
    };
    expect(invoiceIsPaidInFull(invoice, payments)).toBe(true);
    expect(paidInFullOpenSteps(ctx).some((s) => s.kind === "job_open")).toBe(true);
    expect(shouldPromptPaidInFull(ctx)).toBe(true);
  });

  it("prompts when a paid quote has no job, and Later snoozes cleanly", () => {
    const ctx = {
      companyId: CT, invoice, payments,
      quote: { id: "q1", company_id: CT, status: "accepted", customer_id: "c1", customer_name: "Ada" },
      jobs: [],
      unlinkedJobs: [{ id: "j9", company_id: CT, status: "scheduled", title: "Ada install", customer_id: "c1" }],
    };
    const steps = paidInFullOpenSteps(ctx);
    expect(steps[0].kind).toBe("no_job");
    expect(steps[0].suggestedJobId).toBe("j9");
    expect(shouldPromptPaidInFull(ctx, { snoozedUntil: new Date(Date.now() + 3600_000).toISOString() })).toBe(false);
    expect(shouldPromptPaidInFull(ctx, { dismissed: true })).toBe(false);
  });

  it("does not prompt for the other company", () => {
    const ctx = {
      companyId: IND, invoice, payments,
      jobs: [{ id: "j1", company_id: CT, status: "scheduled", quote_id: "q1" }],
    };
    expect(paidInFullOpenSteps(ctx)).toEqual([]);
  });
});

describe("Phase 1: unit-document gate", () => {
  const docs = [{ id: "d1", company_id: CT, doc_type: "delivery_note" }];

  it("blocks plain completion when docs are missing", () => {
    const gate = evaluateUnitDocGate({ companyId: CT, jobId: "j1", documents: docs, links: [], lines: [] });
    expect(gate.satisfied).toBe(false);
    expect(completionBlockedByUnitDocs(true, gate)).toBe(true);
    expect(jobNeedsUnitDocs({ job_type: "installation", quote_id: "q1" })).toBe(true);
    expect(jobNeedsUnitDocs({ job_type: "service" })).toBe(false);
    expect(houseStepNeedsUnitDocs("units")).toBe(true);
    expect(houseStepNeedsUnitDocs("first_fit")).toBe(false);
  });

  it("accepts a linked delivery note, supplier invoice, or warranty", () => {
    const gate = evaluateUnitDocGate({
      companyId: CT, jobId: "j1", documents: docs,
      links: [{ document_id: "d1", company_id: CT, job_id: "j1", status: "confirmed" }],
    });
    expect(gate.satisfied).toBe(true);
    expect(gate.via).toBe("document");
  });

  it("stock-traced intake docs satisfy the gate", () => {
    const gate = evaluateUnitDocGate({
      companyId: CT, jobId: "j1",
      documents: docs,
      intakes: [{ id: "in1", company_id: CT, supplier_document_id: "d1" }],
      movements: [{ company_id: CT, job_id: "j1", intake_id: "in1" }],
    });
    expect(gate.satisfied).toBe(true);
    expect(gate.via).toBe("stock");
  });

  it.each(["existing_stock", "client_supplied", "legacy_pre_field_lynk", "docs_to_follow"] as const)("exception %s unblocks completion", (reason) => {
    const gate = evaluateUnitDocGate({
      companyId: CT, jobId: "j1", documents: [],
      exceptions: [{ company_id: CT, job_id: "j1", reason }],
    });
    expect(gate.satisfied).toBe(true);
    expect(gate.exceptionReason).toBe(reason);
    expect(gate.openDocsToFollow).toBe(reason === "docs_to_follow");
  });

  it("ignores the other company's documents and exceptions", () => {
    const gate = evaluateUnitDocGate({
      companyId: CT, jobId: "j1",
      documents: [{ id: "d2", company_id: IND, doc_type: "delivery_note" }],
      links: [{ document_id: "d2", company_id: IND, job_id: "j1", status: "confirmed" }],
      exceptions: [{ company_id: IND, job_id: "j1", reason: "existing_stock" }],
    });
    expect(gate.satisfied).toBe(false);
  });
});

describe("Phase 2: supplier document linking", () => {
  const docs = [
    { id: "dn1", company_id: CT, supplier_id: "s1", supplier_name: "Fourways", doc_type: "delivery_note", doc_number: "DN-1", po_number: "PO-9", doc_date: "2026-12-01", storage_path: "a.pdf" },
    { id: "dn2", company_id: CT, supplier_id: "s1", supplier_name: "Fourways", doc_type: "delivery_note", doc_number: "DN-1", po_number: "PO-9", doc_date: "2026-12-02", storage_path: null },
    { id: "si1", company_id: CT, supplier_id: "s1", supplier_name: "Fourways", doc_type: "supplier_invoice", doc_number: "INV-77", po_number: "PO-9", doc_date: "2026-12-01", storage_path: "b.pdf" },
    { id: "ind", company_id: IND, supplier_id: "s1", supplier_name: "Fourways", doc_type: "delivery_note", doc_number: "DN-1", storage_path: null },
  ];

  it("Unlinked filter: no job/house link and no stock link", () => {
    const links = [{ document_id: "dn1", company_id: CT, job_id: "j1", status: "confirmed" }];
    const lines = [{ document_id: "si1", company_id: CT, stock_item_id: "st1" }];
    expect(isUnlinkedSupplierDoc(docs[0], CT, links, [], [])).toBe(false);
    expect(unlinkedSupplierDocs(docs, CT, links, lines, []).map((d) => d.id)).toEqual(["dn2"]);
    expect(unlinkedSupplierDocs(docs, IND, [], [], []).map((d) => d.id)).toEqual(["ind"]);
  });

  it("detects duplicate doc numbers and missing files per company", () => {
    expect(duplicateDocGroups(docs, CT)[0].map((d) => d.id).sort()).toEqual(["dn1", "dn2"]);
    expect(duplicateDocGroups(docs, IND)).toEqual([]);
    expect(missingFileDocs(docs, CT).map((d) => d.id)).toEqual(["dn2"]);
  });

  it("project-house link counts as linked", () => {
    const links = [{ document_id: "dn2", company_id: CT, project_house_id: "h1", status: "confirmed" }];
    expect(isUnlinkedSupplierDoc(docs[1], CT, links, [], [])).toBe(false);
  });

  it("pairs a delivery note with a supplier invoice by supplier + PO", () => {
    expect(canPairDocs(docs[0], docs[2])).toBe(true);
    expect(suggestDocPairing(docs[0], docs, CT)[0].id).toBe("si1");
    expect(suggestDocPairing(docs[0], docs, IND)).toEqual([]);
  });

  it("suggests matches by PO, model, or serial", () => {
    const lines = [{ document_id: "dn1", company_id: CT, model_number: "ABC", serial_number: "SN1" }];
    const hits = suggestDocMatches(docs[0], lines, [
      { kind: "job", id: "j1", company_id: CT, label: "Job", po_number: "PO-9", models: ["ABC"] },
      { kind: "house", id: "h1", company_id: IND, label: "House", po_number: "PO-9" },
    ], CT);
    expect(hits.map((h) => h.id)).toEqual(["j1"]);
  });
});

describe("Phase 3: housekeeping summary", () => {
  const now = new Date("2026-12-27T12:00:00+02:00");

  it("counts holes for the active company and excludes retention-only unpaid balances", () => {
    const summary = buildHousekeepingSummary({
      companyId: CT, now,
      quotes: [
        { id: "q1", company_id: CT, status: "accepted", quote_number: "Q-1", total: 1000 },
        { id: "q2", company_id: IND, status: "accepted", quote_number: "Q-IND", total: 9 },
      ],
      jobs: [
        { id: "j-past", company_id: CT, status: "scheduled", title: "Past", scheduled_for: "2026-12-01", quote_id: "q-paid" },
        { id: "j-done", company_id: CT, status: "completed", title: "Done", quote_id: "q-ret", invoice_id: "inv-ret" },
        { id: "j-ind", company_id: IND, status: "scheduled", title: "Other co", scheduled_for: "2026-12-01" },
      ],
      invoices: [
        { id: "inv1", company_id: CT, status: "paid", grand_total: 1000, quote_id: "q1", invoice_number: "INV-1" },
        { id: "inv-ret", company_id: CT, status: "partially_paid", grand_total: 10000, quote_id: "q-ret", deposit_amount: 5000, notes: "retention" },
        { id: "draft", company_id: CT, status: "draft", grand_total: 200, invoice_number: "D-1", created_at: "2026-10-01" },
        { id: "orphan", company_id: CT, status: "paid", grand_total: 50, invoice_number: "OR-1" },
        { id: "inv-ind", company_id: IND, status: "paid", grand_total: 1, quote_id: "q2" },
      ],
      payments: [
        { invoice_id: "inv1", amount: 1000, status: "paid" },
        { invoice_id: "inv-ret", amount: 9000, status: "paid" },
        { invoice_id: "orphan", amount: 50, status: "paid" },
      ],
      docs: [{ id: "dn", company_id: CT, doc_type: "delivery_note", doc_number: "X", storage_path: null }],
      links: [], lines: [], intakes: [],
      houses: [{ id: "h1", company_id: CT, house_no: "12", project_id: "p1" }],
      steps: [{ house_id: "h1", company_id: CT, step_key: "units", done: true }],
      exceptions: [{ id: "ex1", company_id: CT, reason: "docs_to_follow" }],
      bankLines: [
        { id: "b1", company_id: CT, status: "new", amount: 100 },
        { id: "b2", company_id: IND, status: "new", amount: 999 },
      ],
    });
    const by = Object.fromEntries(summary.buckets.map((b) => [b.key, b]));
    expect(by.paid_no_job.count).toBe(1);
    expect(by.past_scheduled.count).toBe(1);
    expect(by.completed_unpaid.count).toBe(0);
    expect(by.old_drafts.count).toBe(1);
    expect(by.unlinked_docs.count).toBe(1);
    expect(by.docs_to_follow.count).toBe(1);
    expect(by.house_invoice_mismatch.count).toBe(1);
    expect(by.paid_orphan_invoice.count).toBe(1);
    expect(by.unallocated_bank.count).toBe(1);
    expect(summary.companyId).toBe(CT);
    expect(summary.buckets.every((b) => b.items.every((i) => !String(i.title).includes("IND") && i.id !== "j-ind" && i.id !== "b2"))).toBe(true);
  });

  it("counts retention as unpaid only after the retention date has passed", () => {
    const held = buildHousekeepingSummary({
      companyId: CT, now,
      quotes: [], jobs: [{ id: "j-done", company_id: CT, status: "completed", title: "House 88", invoice_id: "inv-ret" }],
      invoices: [{ id: "inv-ret", company_id: CT, status: "partially_paid", grand_total: 76426.79, invoice_number: "0010006", deposit_amount: 38213.4, notes: "retention", expected_retention_date: "2027-02-01" }],
      payments: [{ invoice_id: "inv-ret", amount: 72605.46, status: "paid" }],
      docs: [], links: [], lines: [], intakes: [], houses: [], steps: [], exceptions: [], bankLines: [],
    });
    expect(held.buckets.find((b) => b.key === "completed_unpaid")?.count).toBe(0);
    const late = buildHousekeepingSummary({
      companyId: CT, now,
      quotes: [], jobs: [{ id: "j-done", company_id: CT, status: "completed", title: "House 88", invoice_id: "inv-ret" }],
      invoices: [{ id: "inv-ret", company_id: CT, status: "partially_paid", grand_total: 76426.79, invoice_number: "0010006", deposit_amount: 38213.4, notes: "retention", expected_retention_date: "2026-12-01" }],
      payments: [{ invoice_id: "inv-ret", amount: 72605.46, status: "paid" }],
      docs: [], links: [], lines: [], intakes: [], houses: [], steps: [], exceptions: [], bankLines: [],
    });
    expect(late.buckets.find((b) => b.key === "completed_unpaid")?.count).toBe(1);
  });

  it("trend chart stays company-scoped", () => {
    expect(snapshotTrend([
      { company_id: CT, snapshot_date: "2026-12-26", total_open: 4 },
      { company_id: IND, snapshot_date: "2026-12-26", total_open: 99 },
      { company_id: CT, snapshot_date: "2026-12-27", total_open: 3 },
    ], CT)).toEqual([{ date: "2026-12-26", total: 4 }, { date: "2026-12-27", total: 3 }]);
  });

  it("dashboard route and migration files exist; SQL is not applied by the test", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('path="housekeeping"');
    const sql = readFileSync("supabase/migrations/20261227230000_lifecycle_housekeeping.sql", "utf8");
    expect(sql).toContain("Do not apply to production");
    expect(sql).toContain("step_doc_exceptions");
    expect(sql).toContain("admin_housekeeping_summary");
    expect(sql).toContain("project_house_id");
    expect(readFileSync("supabase/rollback/20261227230000_lifecycle_housekeeping_rollback.sql", "utf8")).toContain("DROP TABLE IF EXISTS public.step_doc_exceptions");
    const page = readFileSync("src/pages/admin/AdminHousekeepingPage.tsx", "utf8");
    expect(page).toContain("housekeeping-trend");
    expect(page).toContain("No Open Holes");
  });
});
