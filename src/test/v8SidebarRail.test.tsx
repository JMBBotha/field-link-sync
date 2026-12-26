import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  isAdmin: true,
  isDispatcher: false,
  isFieldAgent: false,
  isSalesRep: false,
  isMain: true,
  isPlatformOwner: true,
  overdue: 0,
  leads: 0,
  waiting: 0,
  mandy: (() => {}) as () => void,
}));

vi.mock("@/hooks/useRole", () => ({
  useRole: () => ({
    isAdmin: state.isAdmin,
    isDispatcher: state.isDispatcher,
    isFieldAgent: state.isFieldAgent,
    roles: state.isAdmin ? ["admin"] : [],
    loading: false,
    userId: "user-1",
  }),
}));
vi.mock("@/hooks/useSalesRep", () => ({
  useSalesRep: () => ({ isSalesRep: state.isSalesRep, loading: false }),
}));
vi.mock("@/hooks/useIsMainCompany", () => ({
  useIsMainCompany: () => ({ isMain: state.isMain, isLoading: false }),
}));
vi.mock("@/components/RequirePlatformOwner", () => ({
  usePlatformOwner: () => ({ isPlatformOwner: state.isPlatformOwner, loading: false }),
}));
vi.mock("@/hooks/useCompanySettings", () => ({
  useCompanySettings: () => ({ settings: { company_name: "Massair CT" }, isLoading: false }),
}));
vi.mock("@/hooks/useSignedInIdentity", () => ({
  useSignedInIdentity: () => ({ name: "Preview User", role: "Admin" }),
}));
vi.mock("@/hooks/useLeadInbox", () => ({
  useLeadInbox: () => ({ leads: [], count: 0, isLoading: false }),
  useNewUncontactedLeads: () => ({ leads: [], count: state.leads, isLoading: false }),
  INBOX_ROUTE: "/admin/dispatch?inbox=1",
}));
vi.mock("@/hooks/useLeadSla", () => ({
  useLeadSla: () => ({ sla: null, row: null }),
  useNow: () => 0,
}));
vi.mock("@/hooks/usePendingApplicants", () => ({
  usePendingApplicants: () => ({ pending: [], count: 0 }),
}));
vi.mock("@/hooks/useBotProposalCount", () => ({
  useBotProposalCount: () => 0,
}));
vi.mock("@/hooks/usePayType", () => ({
  useIsSalaried: () => false,
}));
vi.mock("@/hooks/useCashHealth", () => ({
  useCashHealthEnabled: () => ({ enabled: false, loading: false, companyId: null }),
}));
vi.mock("@/hooks/useInvoiceDue", () => ({
  useInvoiceDue: () => ({ summary: { overdue: { count: state.overdue, amount: 12345 } }, rows: [], loading: false }),
}));
vi.mock("@/lib/mandy/registry", () => ({ openMandyVoice: () => state.mandy() }));
// v7 goal mini card reads company data; its figures are covered in lib/frostedDashboard.test.ts.
vi.mock("@/hooks/useUserCompanyId", () => ({ useUserCompanyId: () => ({ companyId: "co", loading: false }) }));
vi.mock("@/components/v8/AdminHomeFigures", () => ({ useAdminHomeFigures: () => ({ source: undefined }) }));
vi.mock("@/components/v8/roleHome/data", () => ({ countsFor: () => (state.waiting ? { waiting: { count: state.waiting } } : null) }));
vi.mock("@/components/dashboard/frosted/GoalMiniCard", () => ({ default: () => null }));
vi.mock("@/components/schedule/CommissionQuickView", () => ({ default: () => null }));

import V8Sidebar from "@/components/v8/V8Sidebar";
import { NAV_COLLAPSED_KEY } from "@/components/v8/useNavCollapsed";
import { readFileSync } from "fs";

/** jsdom has no layout: pretend the window is this wide (matches the min-width: 1280px query only at 1280+). */
function width(px: number) {
  window.matchMedia = ((q: string) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    return { matches: min ? px >= Number(min[1]) : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

function show(extra: Partial<React.ComponentProps<typeof V8Sidebar>> = {}) {
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <V8Sidebar onCreateLead={() => {}} onSignOut={() => {}} {...extra} />
    </MemoryRouter>,
  );
}
const halo = () => screen.getByTestId("v8-sidebar-halo");

describe("v8 sidebar: expanded (Option A) and collapsed rail (Option B)", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    state.isAdmin = true; state.isDispatcher = false; state.isFieldAgent = false; state.isSalesRep = false; state.isMain = true; state.isPlatformOwner = true;
    state.overdue = 0;
    state.leads = 0;
    state.waiting = 0;
    state.mandy = () => {};
  });

  it("starts expanded at 1280px and up, collapsed from 1024 to 1279px", () => {
    width(1440); show();
    expect(halo().dataset.collapsed).toBe("false");
    cleanup(); width(1280); show();
    expect(halo().dataset.collapsed).toBe("false");
    cleanup(); width(1279); show();
    expect(halo().dataset.collapsed).toBe("true");
    cleanup(); width(1180); show();
    expect(halo().dataset.collapsed).toBe("true");
    cleanup(); width(1024); show();
    expect(halo().dataset.collapsed).toBe("true");
  });

  it("toggles both ways, saves the choice in localStorage only, and a saved choice beats the width", () => {
    width(1440); show();
    const collapse = screen.getByRole("button", { name: "Collapse menu" });
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    expect(collapse).toHaveAttribute("aria-controls", "v8-sidebar");
    fireEvent.click(collapse);
    expect(halo().dataset.collapsed).toBe("true");
    expect(localStorage.getItem(NAV_COLLAPSED_KEY)).toBe("1");
    const expand = screen.getByRole("button", { name: "Expand menu" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    cleanup(); show(); // wide window, but the saved choice wins
    expect(halo().dataset.collapsed).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Expand menu" }));
    expect(halo().dataset.collapsed).toBe("false");
    expect(localStorage.getItem(NAV_COLLAPSED_KEY)).toBe("0");
    cleanup(); width(1100); show(); // narrow window, but the saved choice wins
    expect(halo().dataset.collapsed).toBe("false");
  });

  it("expanded: 240px, logo band, no group counts, divider before More, Create lead reachable, no Ask Mandy or layout switch", () => {
    width(1440);
    const created = vi.fn(); const asked = vi.fn(); state.mandy = asked;
    show({ onCreateLead: created });
    expect(halo().className).toContain("w-[240px]");
    expect(screen.getByTestId("v8-logo-band")).toBeInTheDocument();
    expect(screen.getByAltText("0800-BE-COOL! AC Super Service")).toBeInTheDocument();
    expect(screen.getByTestId("v8-group-Money").textContent).toBe("Money"); // no tiny count
    expect(document.querySelector('[role="separator"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create lead" })); expect(created).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Ask Mandy/ })).toBeNull();
    expect(screen.queryByTestId("layout-toggle")).toBeNull();
    expect(screen.queryByText(/Layout:/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("shows attention counts on Jobs and Invoices, and hides them at zero", () => {
    width(1440);
    state.leads = 4;
    state.waiting = 2;
    show();
    expect(screen.getByTestId("v8-jobs-leads").textContent).toBe("4");
    expect(screen.getByTestId("v8-invoices-waiting").textContent).toBe("2");
    cleanup();
    width(390);
    state.leads = 4;
    state.waiting = 2;
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <V8Sidebar onCreateLead={() => {}} onSignOut={() => {}} mobileOpen onMobileClose={() => {}} />
      </MemoryRouter>,
    );
    const drawer = document.querySelector(".v8-drawer") as HTMLElement;
    expect(within(drawer).getByTestId("v8-jobs-leads").textContent).toBe("4");
    expect(within(drawer).getByTestId("v8-invoices-waiting").textContent).toBe("2");
    cleanup();
    width(1440);
    state.leads = 0;
    state.waiting = 0;
    show();
    expect(screen.queryByTestId("v8-jobs-leads")).toBeNull();
    expect(screen.queryByTestId("v8-invoices-waiting")).toBeNull();
  });

  it("overdue badge is white text on a red pill with the same words", () => {
    width(1440); state.overdue = 3;
    show();
    const pill = screen.getByTestId("v8-invoices-overdue");
    expect(pill.className).toContain("v8-overdue");
    expect(pill.textContent).toContain("3");
    expect(pill.textContent).toMatch(/R\s12\s345\s?overdue/);
    const css = readFileSync("src/components/v8/v8.css", "utf8");
    expect(css).toMatch(/\.v8-overdue \{[^}]*background: #DC2626; color: #fff/);
    // One line: "3 · R 12 345 overdue", full text kept in title and aria-label.
    expect(pill.textContent).toMatch(/^3·R\s12\s345overdue$/);
    expect(pill).toHaveAttribute("title", expect.stringMatching(/^3 · R\s12\s345 overdue$/));
    expect(pill).toHaveAttribute("aria-label", expect.stringMatching(/^3 · R\s12\s345 overdue$/));
    expect(css).toMatch(/\.v8-richer-halo \.v8-overdue[^{]*\{[^}]*flex-direction: row/);
    // Phone drawer (Johan 14 Dec 07:18): same one-line pill, "Invoices" label never squeezed.
    expect(css).toMatch(/\.v8-drawer \.v8-overdue[^{]*\{[^}]*flex-direction: row/);
    expect(css).toMatch(/\.v8-drawer \.v8-nav > \.v8-nav-label \{ flex: none; \}/);
  });

  it("collapsed rail: icon-over-label items, labelled controls, More flyout with the groups, Escape closes", async () => {
    width(1180); state.overdue = 2;
    const created = vi.fn(); const asked = vi.fn(); state.mandy = asked;
    show({ onCreateLead: created });
    expect(halo().className).toContain("w-[88px]");
    for (const name of ["Home", "Jobs", "Stock", "More"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Invoices, 2 · R\s12\s345 overdue$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create lead" })); expect(created).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Ask Mandy" })).toBeNull();
    expect(screen.queryByText(/Layout:/)).toBeNull();
    const more = screen.getByRole("button", { name: "More" });
    expect(more).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(more);
    const fly = await screen.findByRole("dialog", { name: "More menu" });
    for (const t of ["Jobs & requests", "Money", "Suppliers & stock", "Team & settings"]) expect(within(fly).getByText(t)).toBeInTheDocument();
    expect(within(fly).getByRole("button", { name: "Pipeline" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement || document.body, { key: "Escape", code: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "More menu" })).toBeNull());
  });

  it("phone drawer keeps its own layout: no collapse control, no logo band, still has Create lead, no Ask Mandy", () => {
    width(390);
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <V8Sidebar onCreateLead={() => {}} onSignOut={() => {}} mobileOpen onMobileClose={() => {}} />
      </MemoryRouter>,
    );
    const drawer = document.querySelector(".v8-drawer") as HTMLElement;
    expect(drawer).not.toBeNull();
    expect(within(drawer).queryByRole("button", { name: /Collapse menu|Expand menu/ })).toBeNull();
    expect(within(drawer).queryByTestId("v8-logo-band")).toBeNull();
    expect(within(drawer).getByRole("button", { name: "Create lead" })).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /Ask Mandy/ })).toBeNull();
    expect(within(drawer).queryByText(/Layout:/)).toBeNull();
    expect(within(drawer).getByRole("button", { name: /Sign out/ })).toBeInTheDocument();
    expect(within(drawer).queryByTestId("v8-drawer-search")).toBeNull();
  });

  it("phone drawer keeps Search when the header button is gone; desktop sidebar still has no search bar", () => {
    width(390);
    const opened = vi.fn();
    const closed = vi.fn();
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <V8Sidebar onCreateLead={() => {}} onSignOut={() => {}} onSearch={opened} mobileOpen onMobileClose={closed} />
      </MemoryRouter>,
    );
    const drawer = document.querySelector(".v8-drawer") as HTMLElement;
    fireEvent.click(within(drawer).getByTestId("v8-drawer-search"));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
    cleanup();
    width(1440);
    show({ onSearch: opened });
    expect(screen.queryByTestId("v8-drawer-search")).toBeNull();
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  });

  it("tech: rail keeps Job offers and shows no Create lead or Ask Mandy", () => {
    state.isAdmin = false; state.isFieldAgent = true; state.isMain = false; state.isPlatformOwner = false;
    width(1180); show();
    expect(screen.getByRole("button", { name: "Job offers" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create lead" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask Mandy" })).toBeNull();
  });

  it("header has Ask Mandy again and drops New; the phone menu keeps Ask Mandy; no layout switch anywhere live", () => {
    const header = readFileSync("src/components/admin/NewAdminHeader.tsx", "utf8");
    expect(header).not.toContain("v7-new-menu");
    expect(header).toMatch(/hidden sm:inline-flex gap-1\.5/);
    expect(readFileSync("src/components/v8/V8Sidebar.tsx", "utf8")).not.toMatch(/Ask Mandy|LayoutToggle|openMandyVoice/);
    expect(readFileSync("src/components/admin/AdminLayout.tsx", "utf8")).not.toMatch(/ClassicAdmin|useLayoutVersion/);
    expect(header).toContain('data-testid="header-more"');
    expect(header).toContain("<Sparkle");
  });
});
