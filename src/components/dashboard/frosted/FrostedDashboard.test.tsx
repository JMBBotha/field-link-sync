import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "fs";

const state = vi.hoisted(() => ({ goal: 450000 as number | null, payments: [] as unknown[], quotes: [] as unknown[] }));

vi.mock("@/hooks/useRole", () => ({ useRole: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useSignedInIdentity", () => ({ useSignedInIdentity: () => ({ name: "Johan Botha", role: "Admin" }) }));
vi.mock("@/hooks/useLeadInbox", () => ({ useNewUncontactedLeads: () => ({ count: 2, isLoading: false, leads: [] }) }));
vi.mock("@/hooks/useInvoiceDue", () => ({ useInvoiceDue: () => ({ summary: { overdue: { count: 1, amount: 100 } } }) }));
vi.mock("@/components/v8/AdminHomeFigures", () => ({ useAdminHomeFigures: () => ({ source: undefined }) }));
vi.mock("@/components/v8/roleHome/data", () => ({ countsFor: () => null }));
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
});
