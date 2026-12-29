import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

const rpc = vi.fn();
let jobInvoice: string | null = null;
let invoiceStatus = "draft";
let payments: { id: string; status: string }[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (table: string) => {
      const chain: any = {
        select: () => chain, eq: () => chain,
        maybeSingle: async () => table === "jobs" ? { data: { invoice_id: jobInvoice } } : { data: { status: invoiceStatus, invoice_number: "INV-1" } },
        then: (res: any) => res({ data: payments }),
      };
      return chain;
    },
  },
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import CancelJobDialog from "@/components/jobs/CancelJobDialog";
import JobsCalmView from "@/components/jobs/calm/JobsCalmView";
import { CANCEL_JOB_REASONS, cancelJobErrorMessage, isCancelledStatus, canCancelJob } from "@/lib/cancelJob";

const wrap = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
};

beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: { ok: true }, error: null }); jobInvoice = null; invoiceStatus = "draft"; payments = []; });

describe("Cancel job", () => {
  it("offers the five reasons Johan asked for", () => {
    expect(CANCEL_JOB_REASONS.map((r) => r.label)).toEqual(["Admin call only", "Serviced by someone else", "Client cancelled", "Duplicate", "Other"]);
  });

  it("recognises cancelled statuses and who may cancel", () => {
    expect(isCancelledStatus("cancelled")).toBe(true);
    expect(isCancelledStatus("Canceled")).toBe(true);
    expect(isCancelledStatus("scheduled")).toBe(false);
    expect(canCancelJob({ admin: true })).toBe(true);
    expect(canCancelJob(null, true)).toBe(true);
    expect(canCancelJob(null)).toBe(false);
  });

  it("shows a plain paid-invoice message", () => {
    expect(cancelJobErrorMessage("This job has a paid invoice (INV-9), so it can't be cancelled")).toMatch(/^This job has a paid invoice/);
  });

  it("dialog: Cancel job stays tappable, blocks until a reason is picked, then calls cancel_job", async () => {
    wrap(<CancelJobDialog jobId="j1" jobTitle="Technical Service Call — Adele" open onOpenChange={() => {}} />);
    const confirm = screen.getByTestId("cancel-job-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Admin call only"));
    fireEvent.click(confirm);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_job", { p_job: "j1", p_reason: "admin_call", p_note: null }));
  });

  it("dialog: Other needs a short typed reason before calling cancel_job", async () => {
    wrap(<CancelJobDialog jobId="j1" open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByLabelText("Other"));
    const confirm = screen.getByTestId("cancel-job-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("cancel-job-note"), { target: { value: "Wrong address" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_job", { p_job: "j1", p_reason: "other", p_note: "Wrong address" }));
  });

  it("dialog: blocks cancelling when the job's invoice is paid", async () => {
    jobInvoice = "inv1"; invoiceStatus = "paid";
    wrap(<CancelJobDialog jobId="j1" open onOpenChange={() => {}} />);
    await screen.findByTestId("cancel-job-blocked");
    expect(screen.getByTestId("cancel-job-blocked").textContent).toContain("paid invoice (INV-1)");
    expect(screen.queryByTestId("cancel-job-confirm")).toBeNull();
  });

  it("dialog: blocks cancelling when a payment is recorded", async () => {
    jobInvoice = "inv1"; invoiceStatus = "sent"; payments = [{ id: "p1", status: "paid" }];
    wrap(<CancelJobDialog jobId="j1" open onOpenChange={() => {}} />);
    await screen.findByTestId("cancel-job-blocked");
  });
});

const baseProps: any = {
  tab: "today", onTab: () => {}, dateLabel: "Tue 15 Dec", onNew: () => {},
  leads: [], leadsTotal: 0, showAllLeads: false, onShowAll: () => {},
  people: [], blocks: [], unassigned: [{ id: "u1", title: "Adele", lane: "service" }], weekDays: [],
  everyone: "all", everyoneOptions: [], onEveryone: () => {},
  chip: null, onChip: () => {}, counts: { leadsNotContacted: 0, late: 0, unassigned: 1 },
  onCallLead: () => {}, onAssignLead: () => {}, onOpenLead: () => {},
  onAssignJob: () => {}, onOpenJob: () => {}, onOpenBlock: () => {},
};

describe("Jobs page: Cancelled filter and card cancel", () => {
  it("shows a Cancelled filter with Reopen job, and Cancel job on unassigned cards", () => {
    const onReopen = vi.fn(); const onCancelJob = vi.fn(); const onToggle = vi.fn();
    const cancelled = { open: true, onToggle, count: 2, busyId: null, onOpen: vi.fn(), onReopen,
      rows: [
        { id: "j1", kind: "job" as const, title: "Technical Service Call — Adele", client: "Adele", reason: "Admin call only" },
        { id: "l1", kind: "lead" as const, title: "Technical Service Call", client: "Natasha Adriaan", reason: "Unit already serviced by another company" },
      ] };
    render(<JobsCalmView {...baseProps} cancelled={cancelled} onCancelJob={onCancelJob} />);
    expect(screen.getByTestId("jobs-cancelled-filter").textContent).toContain("Cancelled");
    const list = screen.getByTestId("jobs-cancelled-list");
    expect(list.textContent).toContain("Adele");
    expect(list.textContent).toContain("Natasha Adriaan");
    const reopens = screen.getAllByTestId("jobs-reopen");
    expect(reopens).toHaveLength(2);
    fireEvent.click(reopens[1]);
    expect(onReopen).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }));
  });

  it("unassigned card has Cancel job; closed filter shows the normal lists", () => {
    const onCancelJob = vi.fn();
    render(<JobsCalmView {...baseProps} onCancelJob={onCancelJob}
      cancelled={{ open: false, onToggle: () => {}, count: 0, rows: [], onOpen: () => {}, onReopen: () => {} }} />);
    expect(screen.queryByTestId("jobs-cancelled-list")).toBeNull();
    const btns = screen.getAllByTestId("jobs-cancel-card");
    fireEvent.click(btns[0]);
    expect(onCancelJob).toHaveBeenCalledWith("u1");
  });

  it("job detail has Cancel job and Reopen job for cancelled jobs", () => {
    const src = readFileSync("src/pages/admin/AdminJobDetailPage.tsx", "utf8");
    expect(src).toContain('data-testid="job-cancel"');
    expect(src).toContain("Cancel job</Button>");
    expect(src).toContain('data-testid="reopen-cancelled-btn"');
    expect(src).not.toContain("Cancel visit</Button>");
  });
});

describe("Cancel job SQL", () => {
  const sql = readFileSync("supabase/manual/20261215080000_cancel_job.sql", "utf8");
  it("is soft, logs reason and who, blocks paid invoices, and can be reopened", () => {
    expect(sql).toContain("SET status = 'cancelled'");
    expect(sql).not.toMatch(/DELETE FROM public\.jobs/i);
    expect(sql).toContain("'job_cancelled'");
    expect(sql).toContain("paid invoice");
    expect(sql).toContain("reopen_cancelled_job");
    expect(sql).toContain("'old_status', j.status");
  });
});
