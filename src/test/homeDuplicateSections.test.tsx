import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { ADMIN_HOME_ROUTES, cashProjectionSlices } from "@/lib/roleHome";
import { countAdminHome, MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
import { buildYardHome, type YardJob } from "@/lib/yardView";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Home must not touch the database"); }) },
}));

const NOW = new Date("2026-12-19T10:00:00+02:00");
const invoices: HomeInvoice[] = [
  { id: "sent-1", company_id: MASSAIR_CT_ID, status: "sent", sent_at: "2026-12-01", grand_total: 8000, notes: "DEPOSIT", invoice_number: "D-1", customer_name: "Sample client", expected_deposit_date: "2026-12-22" },
];
const jobs: YardJob[] = [{
  id: "job-1",
  company_id: MASSAIR_CT_ID,
  status: "scheduled",
  title: "Install",
  job_type: "installation",
  customer_name: "Harbour",
  scheduled_for: "2026-12-19T08:30:00+02:00",
  assignee_name: "Tech A",
}];

/** Same screen the frosted Admin Home renders; `frosted` passes the flags AdminHomePage gives it. */
function Home({ frosted }: { frosted: boolean }) {
  const counts = countAdminHome({ companyId: MASSAIR_CT_ID, now: NOW, invoices });
  const yard = buildYardHome({
    companyId: MASSAIR_CT_ID, now: NOW, invoices, jobs, leads: [], quotes: [],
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
      hideGreeting={frosted}
      hideJobsBeingDone={frosted}
      eyebrow="SATURDAY, 19 DEC"
      title="Good morning, Johan"
      companyName="Demo company (Pty) Ltd"
      invoice={null}
      crew={[]}
      levels={[]}
      orders={[]}
      slices={cashProjectionSlices(counts)}
      model={yard}
      onSlice={() => {}}
      onReview={() => {}}
      onInvoice={() => {}}
      jobsHref={ADMIN_HOME_ROUTES.jobs}
    />
  );
}

function frostedBranch(): string {
  const page = readFileSync("src/pages/admin/AdminHomePage.tsx", "utf8");
  const start = page.indexOf("if (usesFrostedHome(v8Role))");
  const end = page.indexOf("\n  return (", start + 10);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return page.slice(start, end);
}

describe("frosted Admin Home without duplicate sections (Johan 19 Dec 2026)", () => {
  it("drops 'Earlier home detail' from the frosted Home but keeps it on the technician map home", () => {
    const frosted = frostedBranch();
    expect(frosted).toContain("<FrostedDashboard");
    expect(frosted).toContain("hideJobsBeingDone");
    expect(frosted).not.toContain("home-earlier-detail");
    expect(frosted).not.toContain("Earlier home detail");
    for (const legacy of ["<HomeFocus", "<V8RoleHome", "<NextStepsPanel", "<FieldPresenceBoard", "<SalesMyJobs", "<OfferCards", "<HomeC"]) {
      expect(frosted).not.toContain(legacy);
    }
    const page = readFileSync("src/pages/admin/AdminHomePage.tsx", "utf8");
    const tech = page.slice(page.indexOf("\n  return (", page.indexOf("if (usesFrostedHome(v8Role))") + 10));
    expect(tech).toContain("home-earlier-detail");
    expect(tech).toContain("<AdminLiveHome />");
    expect(tech).not.toContain("hideJobsBeingDone");
  });

  it("does not show 'Jobs being done' on the frosted Home, and keeps the cash-flow cards and compact Jobs row", () => {
    render(<MemoryRouter><Home frosted /></MemoryRouter>);
    expect(screen.queryByTestId("jobs-being-done-section")).toBeNull();
    expect(screen.queryByText("Jobs being done")).toBeNull();
    expect(screen.queryByText("Earlier home detail")).toBeNull();
    expect(screen.getByTestId("cashflow-cards")).toBeInTheDocument();
    expect(screen.getByTestId("cf-cash-card")).toBeInTheDocument();
    expect(screen.getByTestId("cf-coming-card")).toBeInTheDocument();
    // The compact Jobs row is gone as well: today's jobs sit on the Jobs being done today card and Work in motion is below.
    expect(screen.queryByTestId("money-jobs")).toBeNull();
    expect(screen.queryByTestId("yard-counts")).toBeNull();
    // The compact Open leads row is gone too: it repeated the Open leads list (Johan 19 Dec 2026).
    expect(screen.queryByTestId("money-open-leads")).toBeNull();
    // Open leads list stays, now under the jobs card.
    expect(screen.getByTestId("open-leads-section")).toBeInTheDocument();
    expect(screen.getByTestId("today-jobs-card")).toBeInTheDocument();
  });

  it("still shows 'Jobs being done' on the technician map home", () => {
    render(<MemoryRouter><Home frosted={false} /></MemoryRouter>);
    expect(screen.getByTestId("jobs-being-done-section")).toHaveTextContent("Harbour");
    // Technician map home keeps the compact Jobs row and the Sales leads strip.
    expect(screen.getByTestId("money-jobs")).toBeInTheDocument();
    expect(screen.getByTestId("yard-sales")).toBeInTheDocument();
  });

  it("hides the orange ready-to-invoice banner and the Sales leads strip on the frosted Home only", () => {
    const draft: HomeInvoice[] = [{ id: "d1", company_id: MASSAIR_CT_ID, status: "draft", grand_total: 18400, invoice_number: "INV-D-1", customer_name: "Sample client" }];
    const kpis = [
      { key: "jobs", label: "Jobs today", value: "1", sub: "1 installation", href: "/admin/jobs" },
      { key: "invoice", label: "Ready to invoice", value: "R 18 400", sub: "1 invoice to send", href: "/admin/invoices?state=draft", solid: true },
    ] as Parameters<typeof AdminHomeScreen>[0]["kpis"];
    const view = (frosted: boolean) => (
      <MemoryRouter>
        <AdminHomeScreen
          hideGreeting={frosted}
          hideJobsBeingDone={frosted}
          eyebrow="" title="Good morning, Johan"
          invoice={{ count: 1, total: "R 18 400" }}
          crew={[]} levels={[]} orders={[]} slices={[]}
          model={buildYardHome({ companyId: MASSAIR_CT_ID, now: NOW, invoices: draft })}
          kpis={kpis}
          onSlice={() => {}} onReview={() => {}} onInvoice={() => {}}
        />
      </MemoryRouter>
    );
    const frosted = render(view(true));
    expect(screen.queryByTestId("jobs-ready-to-invoice")).toBeNull();
    // The Ready to invoice tile stays and opens the same draft invoices list the banner's Review and send opened.
    expect(screen.queryByTestId("home-kpi-jobs")).toBeNull();
    expect(screen.getByTestId("jobs-today-figure")).toHaveTextContent("1");
    expect(screen.getByTestId("home-kpi-invoice")).toHaveAttribute("href", ADMIN_HOME_ROUTES.reviewSend);
    expect(ADMIN_HOME_ROUTES.reviewSend).toBe("/admin/invoices?state=draft");
    expect(screen.queryByTestId("yard-sales")).toBeNull();
    expect(screen.queryByText("Sales leads")).toBeNull();
    expect(screen.getByTestId("work-in-motion")).toBeInTheDocument();
    frosted.unmount();
    render(view(false));
    expect(screen.getByTestId("jobs-ready-to-invoice")).toBeInTheDocument();
    expect(screen.getByTestId("yard-sales")).toBeInTheDocument();
  });
});
