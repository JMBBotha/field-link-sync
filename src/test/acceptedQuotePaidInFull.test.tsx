import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { isInvoicePaidInFull } from "@/components/shared/DepositPaymentChip";
import { isInstallJobCompleted, quoteShowsProminentFullBuilder } from "@/lib/quoteSettledActions";

const invoiceState = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));
const jobState = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));
const handoffState = vi.hoisted(() => ({
  current: { role: "ops", default_mode: "manual", job_id: null, technician: null, pending: 0, round: null, unclaimed: false } as Record<string, unknown>,
}));

vi.mock("@/lib/depositInvoice", async (orig) => ({
  ...(await orig<typeof import("@/lib/depositInvoice")>()),
  fetchQuoteInvoice: async () => invoiceState.current,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, session: {}, loading: false }) }));
vi.mock("@/hooks/useLaneStaff", () => ({ useLaneStaff: () => ({ technicians: [{ id: "t1", full_name: "Thabo" }] }) }));
vi.mock("@/hooks/useRole", () => ({ useRole: () => ({ isAdmin: true, loading: false }) }));
vi.mock("@/hooks/useQuoteLabourMinutes", () => ({ useQuoteLabourMinutes: () => ({ data: 180 }) }));
vi.mock("@/components/scheduling/ClashGuard", () => ({
  useClashGuard: () => ({ confirmBooking: async () => true, flushOverride: async () => {}, dialog: null }),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string): any => {
    const api: any = {
      select: () => api,
      eq: () => api,
      like: () => api,
      order: () => api,
      limit: () => api,
      maybeSingle: async () => {
        if (table === "quotes") {
          return {
            data: {
              id: "q-0076", quote_number: "Q-2026-0076", status: "accepted", company_id: "c1",
              customer_id: "cu1", lead_id: "l1", customer_name: "Paid Client", sales_engineer_id: "u1",
              public_token: "tok", total: 21669.38, payment_plan: null,
              customers: { email: "a@b.c", phone: "0820000000", name: "Paid Client" },
            },
            error: null,
          };
        }
        if (table === "jobs") return { data: jobState.current, error: null };
        if (table === "leads") return { data: { latitude: null, longitude: null }, error: null };
        if (table === "customers") return { data: { latitude: null, longitude: null }, error: null };
        return { data: null, error: null };
      },
      then: (res: any) => res({ data: table === "invoices" ? [] : [], error: null }),
    };
    return api;
  };
  return {
    supabase: {
      from: (table: string) => chain(table),
      rpc: async (name: string) => {
        if (name === "install_handoff_status") return { data: handoffState.current, error: null };
        return { data: null, error: null };
      },
    },
  };
});

import AcceptedWorkSection from "@/components/quoting/AcceptedWorkSection";

const paidInvoice = {
  id: "inv-10034",
  invoice_number: "0010034",
  status: "paid",
  grand_total: 21669.38,
  amount_paid: 21669.38,
  remaining: 0,
  paid_date: "2026-12-18",
  notes: null,
};

const depositOnlyInvoice = {
  id: "inv-dep",
  invoice_number: "0010099",
  status: "partially_paid",
  grand_total: 21669.38,
  deposit_amount: 15168.57,
  amount_paid: 15168.57,
  remaining: 6500.81,
  paid_date: null,
  notes: "DEPOSIT — 70%",
};

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AcceptedWorkSection quoteId="q-0076" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  invoiceState.current = paidInvoice;
  jobState.current = null;
  handoffState.current = { role: "ops", default_mode: "manual", job_id: null, technician: null, pending: 0, round: null, unclaimed: false };
});

describe("paid-in-full allocation math", () => {
  it("treats remaining 0 as paid in full, even when status is not paid", () => {
    expect(isInvoicePaidInFull({ id: "i", status: "sent", grand_total: 21669.38, amount_paid: 21669.38, remaining: 0 })).toBe(true);
  });
  it("does not treat a cleared deposit with a balance still due as paid in full", () => {
    expect(isInvoicePaidInFull(depositOnlyInvoice)).toBe(false);
  });
  it("does not guess paid in full from status or paid_date when totals are unknown", () => {
    expect(isInvoicePaidInFull({ id: "i", status: "paid", paid_date: "2026-12-18", grand_total: 21669.38 })).toBe(false);
  });
  it("hides the prominent Full builder CTA only for an accepted quote whose invoice is paid in full", () => {
    expect(quoteShowsProminentFullBuilder({ canEdit: true, quoteStatus: "accepted", invoice: paidInvoice })).toBe(false);
    expect(quoteShowsProminentFullBuilder({ canEdit: true, quoteStatus: "accepted", invoice: depositOnlyInvoice })).toBe(true);
    expect(quoteShowsProminentFullBuilder({ canEdit: true, quoteStatus: "draft", invoice: paidInvoice })).toBe(true);
    expect(quoteShowsProminentFullBuilder({ canEdit: false, quoteStatus: "accepted", invoice: paidInvoice })).toBe(false);
  });
  it("treats completed installation jobs as done", () => {
    expect(isInstallJobCompleted({ status: "completed" })).toBe(true);
    expect(isInstallJobCompleted({ status: "scheduled", completed_at: "2026-12-18T10:00:00Z" })).toBe(true);
    expect(isInstallJobCompleted({ status: "scheduled" })).toBe(false);
  });
});

describe("AcceptedWorkSection settled vs deposit-paid", () => {
  it("paid in full with no install job: Invoice + Paid in full, no deposit send buttons, no Pass CTA", async () => {
    mount();
    await waitFor(() => expect(screen.getByText("0010034")).toBeTruthy());
    expect(screen.getByText(/Invoice/)).toBeTruthy();
    expect(screen.getByTestId("invoice-paid-in-full")).toHaveTextContent("Paid in full");
    expect(screen.queryByText("Deposit invoice")).toBeNull();
    expect(screen.queryByText("Deposit paid")).toBeNull();
    expect(screen.queryByTitle("Email deposit request")).toBeNull();
    expect(screen.queryByTitle("WhatsApp deposit request")).toBeNull();
    expect(screen.queryByTitle("Copy deposit link")).toBeNull();
    expect(screen.getByText(/View invoice/)).toBeTruthy();
    expect(screen.getByTestId("settled-no-install-job")).toHaveTextContent("Paid in full — no installation job recorded");
    expect(screen.queryByTestId("handoff-open")).toBeNull();
    expect(screen.queryByText("Pass to Technical / Installation")).toBeNull();
  });

  it("deposit paid with balance still due keeps Deposit paid, send buttons, and Pass to Technical", async () => {
    invoiceState.current = depositOnlyInvoice;
    mount();
    await waitFor(() => expect(screen.getByText("0010099")).toBeTruthy());
    expect(screen.getByText(/Deposit invoice/)).toBeTruthy();
    expect(screen.getByText("Deposit paid")).toBeTruthy();
    expect(screen.queryByTestId("invoice-paid-in-full")).toBeNull();
    expect(screen.getByTitle("Email deposit request")).toBeTruthy();
    expect(screen.getByTitle("WhatsApp deposit request")).toBeTruthy();
    expect(screen.getByTitle("Copy deposit link")).toBeTruthy();
    expect(screen.getByTestId("handoff-open")).toHaveTextContent("Pass to Technical / Installation");
    expect(screen.queryByTestId("settled-no-install-job")).toBeNull();
  });

  it("paid in full with an existing install job still shows Open job", async () => {
    jobState.current = { id: "job-1", title: "Install", status: "completed", scheduled_for: "2026-12-10T08:00:00Z", completed_at: "2026-12-10T16:00:00Z" };
    handoffState.current = { role: "ops", default_mode: "manual", job_id: "job-1", technician: null, pending: 0, round: null, unclaimed: true };
    mount();
    await waitFor(() => expect(screen.getByText(/Open job/)).toBeTruthy());
    expect(screen.getByTestId("invoice-paid-in-full")).toHaveTextContent("Paid in full");
    expect(screen.getByText(/Installation job created/)).toBeTruthy();
    expect(screen.queryByTestId("handoff-again")).toBeNull();
    expect(screen.queryByText("Pick technician")).toBeNull();
    expect(screen.queryByText("Offer again")).toBeNull();
    expect(screen.queryByTestId("handoff-open")).toBeNull();
  });
});

describe("quote page wires the settled Full builder rule", () => {
  it("hides the top Full builder CTA through quoteShowsProminentFullBuilder", () => {
    const page = readFileSync("src/pages/admin/AdminEstimateDetailPage.tsx", "utf8");
    expect(page).toContain("quoteShowsProminentFullBuilder");
    expect(page).toContain("{showFullBuilder && (");
    expect(page).toContain('data-testid="quote-edit-top"');
    const builder = readFileSync("src/components/quoting/EstimateBuilder.tsx", "utf8");
    expect(builder).toContain("Show client view");
    expect(builder).toContain("Price list");
  });
});
