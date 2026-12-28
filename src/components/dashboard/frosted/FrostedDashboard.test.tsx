import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "fs";

const state = vi.hoisted(() => ({ goal: 450000 as number | null, payments: [] as unknown[], quotes: [] as unknown[], leads: 2, overdue: 1, waiting: 0 }));

vi.mock("@/hooks/useRole", () => ({ useRole: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useSignedInIdentity", () => ({ useSignedInIdentity: () => ({ name: "Johan Botha", role: "Admin" }) }));
vi.mock("@/hooks/useLeadInbox", () => ({ INBOX_ROUTE: "/admin/dispatch?inbox=1", useNewUncontactedLeads: () => ({ count: state.leads, isLoading: false, leads: [] }) }));
vi.mock("@/hooks/useInvoiceDue", () => ({ useInvoiceDue: () => ({ summary: { overdue: { count: state.overdue, amount: 100 } }, rows: state.overdue === 1 ? [{ invoice_id: "inv-late", days: 4, waiting: false }] : [] }) }));
vi.mock("@/components/v8/AdminHomeFigures", () => ({ useAdminHomeFigures: () => ({ source: undefined }) }));
vi.mock("@/components/v8/roleHome/data", () => ({ countsFor: () => (state.waiting ? { owed: { total: 0, lines: [] }, waiting: { count: state.waiting, lines: [{ href: "/admin/invoices/inv-draft" }] } } : null) }));
vi.mock("./useFrostedData", () => ({
  useFrostedData: () => ({
    companyId: "co",
    money: { data: { payments: state.payments, quotes: state.quotes, activeJobs: 3 }, isLoading: false, isError: false },
    goal: { data: { id: "cs", raw: {}, goal: state.goal } },
  }),
  useSaveRevenueGoal: () => async () => {},
}));

import FrostedDashboard from "./FrostedDashboard";

import { todayInJohannesburg } from "@/lib/todaysJobs";
const ym = todayInJohannesburg().slice(0, 7);

describe("FrostedDashboard", () => {
  it("shows real figures, the live pill and the goal gauge", () => {
    state.goal = 450000;
    state.payments = [{ amount: 90000, payment_date: `${ym}-01`, status: "paid" }];
    state.quotes = [];
    state.leads = 2;
    state.overdue = 1;
    render(<MemoryRouter><FrostedDashboard showMapLink /></MemoryRouter>);
    expect(screen.getByTestId("fd-live").textContent).toContain("3 active jobs");
    expect(screen.getByTestId("fd-greeting").textContent).toContain("Johan");
    const greeting = screen.getByTestId("fd-greeting");
    const date = screen.getByTestId("fd-date");
    const live = screen.getByTestId("fd-live");
    const actions = screen.getByTestId("fd-new-quote");
    expect(greeting.compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(date.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(live.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const chart = screen.getByTestId("fd-revenue-card");
    const stats = screen.getByTestId("fd-range-stats");
    expect(chart.contains(screen.getByTestId("fd-mini-revenue"))).toBe(false);
    expect(stats.contains(screen.getByTestId("fd-mini-revenue"))).toBe(true);
    expect(stats.contains(screen.getByTestId("fd-mini-accepted"))).toBe(true);
    expect(stats.contains(screen.getByTestId("fd-mini-avg"))).toBe(true);
    expect(stats.contains(screen.getByTestId("fd-mini-outstanding"))).toBe(true);
    expect(chart.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("fd-kpi-revenue").textContent).toContain("R 90 000");
    expect(screen.getByTestId("fd-mini-revenue")).toHaveAttribute("href", `/admin/invoices?state=paid&period=${ym}`);
    expect(screen.getByTestId("fd-mini-outstanding")).toHaveAttribute("href", "/admin/invoices?state=unpaid");
    fireEvent.click(screen.getByTestId("fd-mini-outstanding"));
    expect(screen.getByTestId("home-source-sheet")).toHaveTextContent("Outstanding");
    expect(screen.getByTestId("home-source-sheet-go")).toHaveAttribute("href", "/admin/invoices?state=unpaid");
    expect(screen.getByTestId("fd-mini-accepted")).toHaveAttribute("href", "/admin/quotes?status=accepted&type=estimate");
    expect(screen.getByTestId("fd-goal-pct").textContent).toBe("20%");
    expect(screen.getByTestId("fd-new-quote")).toBeTruthy();
    expect(screen.getByTestId("fd-live-map")).toBeTruthy();
    const goalCard = screen.getByTestId("fd-goal-card");
    const customize = screen.getByTestId("fd-customize");
    expect(goalCard.contains(customize)).toBe(true);
    expect(screen.getByTestId("fd-dashboard").querySelector(".fd-hbtns")?.contains(customize)).toBe(false);
    const css = readFileSync("src/components/dashboard/frosted/frosted.css", "utf8");
    expect(css).toContain(".fd-hbtns .fd-live-map { display: none; }");
    expect(css).toContain(".fd-head > .min-w-0 { display: contents; }");
    expect(css).toContain(".fd-goal-edit");
    // No earlier data: no trend pill on the range, no fabricated comparison.
    expect(screen.queryByTestId("fd-range-delta")).toBeNull();
    fireEvent.click(customize);
    expect(screen.getByTestId("fd-goal-editor")).toHaveTextContent("Monthly revenue goal");
  });

  it("offers to set a goal instead of inventing one", () => {
    state.goal = null;
    render(<MemoryRouter><FrostedDashboard /></MemoryRouter>);
    expect(screen.getByTestId("fd-goal-set").textContent).toBe("Set a monthly goal");
    expect(screen.getByTestId("fd-goal-card").contains(screen.getByTestId("fd-customize"))).toBe(true);
    expect(screen.queryByTestId("fd-pace")).toBeNull();
    expect(screen.queryByTestId("fd-live-map")).toBeNull();
  });

  it("opens the attention lists from the greeting line", () => {
    state.goal = 450000;
    state.leads = 2;
    state.overdue = 1;
    state.waiting = 0;
    const mixed = render(<MemoryRouter><FrostedDashboard /></MemoryRouter>);
    expect(screen.getByTestId("fd-attention").textContent).toBe("3 items need your attention");
    fireEvent.click(screen.getByTestId("fd-attention"));
    expect(screen.getByTestId("home-source-sheet")).toHaveTextContent("Needs your attention");
    expect(screen.getByTestId("home-source-sheet").querySelector("[data-testid='home-card-peek']")).toBeNull();
    expect(screen.getByTestId("fd-source-line-leads")).toHaveAttribute("href", "/admin/dispatch?inbox=1");
    expect(screen.getByTestId("fd-source-line-overdue")).toHaveAttribute("href", "/admin/invoices/inv-late");
    mixed.unmount();

    state.leads = 1;
    state.overdue = 0;
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<FrostedDashboard />} />
          <Route path="/admin/dispatch" element={<div data-testid="went-inbox">Inbox</div>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("fd-attention"));
    expect(screen.getByTestId("went-inbox")).toBeTruthy();
  });

  it("lists each attention item once and opens the matching invoice list", () => {
    state.goal = 450000;
    state.leads = 0;
    state.waiting = 1;
    state.overdue = 1;
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<FrostedDashboard />} />
          <Route path="/admin/invoices/:id" element={<div data-testid="went-invoice">Invoice</div>} />
          <Route path="/admin/invoices" element={<div data-testid="went-invoices">Invoices</div>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("fd-attention"));
    const sheet = screen.getByTestId("home-source-sheet");
    expect(sheet.querySelector("[data-testid='home-card-peek']")).toBeNull();
    expect(screen.getByTestId("fd-source-lines").querySelectorAll("a")).toHaveLength(2);
    expect(screen.getByTestId("fd-source-line-waiting")).toHaveTextContent("1 invoice to send");
    expect(screen.getByTestId("fd-source-line-overdue")).toHaveTextContent("1 overdue invoice");
    expect(screen.getByTestId("fd-source-line-waiting")).toHaveAttribute("href", "/admin/invoices/inv-draft");
    expect(screen.getByTestId("fd-source-line-overdue")).toHaveAttribute("href", "/admin/invoices/inv-late");
    expect(screen.getByTestId("home-source-sheet-go")).toHaveAttribute("href", "/admin/invoices/inv-draft");
    expect(screen.getByTestId("home-source-sheet-go")).toHaveTextContent("Open 1 invoice to send");
    const css = readFileSync("src/components/v8/roleHome/roleHome.css", "utf8");
    expect(css).not.toContain("inset: 8vh 0 0");
    expect(css).toContain("max-height: min(88dvh, 88vh)");
    fireEvent.click(screen.getByTestId("fd-source-line-overdue"));
    expect(screen.getByTestId("went-invoice")).toBeTruthy();
  });

  it("leaves Nothing waiting as plain text", () => {
    state.leads = 0;
    state.overdue = 0;
    state.waiting = 0;
    render(<MemoryRouter><FrostedDashboard /></MemoryRouter>);
    expect(screen.getByTestId("fd-date").textContent).toContain("Nothing waiting on you");
    expect(screen.queryByTestId("fd-attention")).toBeNull();
  });
});
