import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { ADMIN_HOME_ROUTES, cashProjectionSlices } from "@/lib/roleHome";
import { countAdminHome, MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
import { buildYardHome } from "@/lib/yardView";
import type { HomeKpi } from "@/lib/homeKpis";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Home must not touch the database"); }) },
}));

const NOW = new Date("2026-12-20T10:00:00+02:00");
const invoices: HomeInvoice[] = [
  { id: "sent-1", company_id: MASSAIR_CT_ID, status: "sent", sent_at: "2026-12-01", grand_total: 8000, notes: "DEPOSIT", invoice_number: "D-1", customer_name: "Sample client", expected_deposit_date: "2026-12-22" },
];

const kpis: HomeKpi[] = [
  { key: "jobs", label: "Jobs today", value: "0", sub: "Nothing booked today", href: "/admin/jobs", solid: false },
  { key: "leads", label: "New leads", value: "0", sub: "All contacted", href: "/admin/requests", solid: false },
  { key: "quotes", label: "Quotes open", value: "R 1 000", sub: "1 quote sent, not accepted", href: "/admin/quotes", solid: false },
  { key: "invoice", label: "Ready to invoice", value: "R 18 400", sub: "1 invoice to send", href: "/admin/invoices?state=draft", solid: true },
];

function Home() {
  const counts = countAdminHome({ companyId: MASSAIR_CT_ID, now: NOW, invoices });
  const yard = buildYardHome({
    companyId: MASSAIR_CT_ID, now: NOW, invoices,
    jobs: [],
    leads: [{ id: "n1", company_id: MASSAIR_CT_ID, status: "pending", customer_name: "Demo Client 1", primary_intent: "sales", service_type: "installation" }],
    quotes: [],
    bankState: "ready",
    bank: {
      accounts: [{ id: "a", label: "FNB", account_ref: null, include: true, sort: 1 }],
      balances: [{ id: "b", account_id: "a", balance: 9631, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
    },
    booksState: "ready",
    books: { receipts: [], commitments: [], allocations: [] },
  });
  return (
    <AdminHomeScreen
      hideGreeting
      hideJobsBeingDone
      eyebrow="" title="Good morning, Johan"
      invoice={null} crew={[]} levels={[]} orders={[]} slices={cashProjectionSlices(counts)}
      model={yard}
      kpis={kpis}
      onSlice={() => {}} onReview={() => {}} onInvoice={() => {}}
      jobsHref={ADMIN_HOME_ROUTES.jobs}
    />
  );
}

describe("Admin Home jobs card without the Jobs today tile", () => {
  it("drops the Jobs today tile and keeps today's jobs, booking, yard view, and open leads on two cards", () => {
    render(<MemoryRouter><Home /></MemoryRouter>);

    expect(screen.queryByTestId("home-kpi-jobs")).toBeNull();
    expect(screen.queryByText("Jobs today")).toBeNull();
    expect(screen.getByTestId("home-kpi-leads")).toBeInTheDocument();
    expect(screen.getByTestId("home-kpis")).toHaveAttribute("data-count", "3");
    // Phone: two columns. Ready to invoice stays the same width as New leads and Quotes open.
    const css = readFileSync("src/components/v8/roleHome/roleHome.css", "utf8");
    expect(css).toContain('@media (max-width: 1023px) { .home-kpis, .home-kpis[data-count="3"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }');
    expect(css).not.toContain('.home-kpis[data-count="3"] .home-kpi.is-solid { grid-column: 1 / -1; }');
    expect(screen.getByTestId("home-kpi-invoice")).toHaveTextContent("Ready to invoice");
    expect(screen.getByTestId("home-kpi-quotes")).toHaveTextContent("Quotes open");

    const jobs = screen.getByTestId("today-jobs-card");
    expect(jobs).toHaveTextContent("Jobs being done today");
    expect(screen.getByTestId("jobs-today-figure")).toHaveTextContent("0");
    expect(screen.getByTestId("jobs-today-figure")).toHaveTextContent("Nothing booked today");
    expect(screen.getByTestId("today-jobs-heading")).toHaveAttribute("href", "/admin/jobs");
    expect(screen.getByTestId("open-yard-view")).toHaveAttribute("href", "#work-in-motion");
    expect(screen.getByTestId("who-is-where")).toHaveAttribute("href", "/admin/map");
    for (const book of screen.getAllByTestId("book-today-job")) {
      expect(book).toHaveAttribute("href", "/admin/jobs?new=1");
    }
    expect(screen.getByTestId("home-open-leads-summary")).toHaveAttribute("href", "#open-leads");
    expect(screen.getByTestId("home-open-leads-summary")).toHaveTextContent("1 lead still open");

    const leads = screen.getByTestId("open-leads-section");
    expect(jobs.compareDocumentPosition(leads) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(leads.compareDocumentPosition(screen.getByTestId("material-stock-levels")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("open-leads-count")).toHaveTextContent("1");
    expect(screen.getAllByRole("heading", { name: "Open leads" })).toHaveLength(1);

    fireEvent.click(screen.getByTestId("home-open-leads-summary"));
    expect(screen.getByTestId("open-leads-section")).toBeInTheDocument();
  });
});
