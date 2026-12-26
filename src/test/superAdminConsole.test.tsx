import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import AdminSuperConsolePage from "@/pages/admin/AdminSuperConsolePage";
import { SUPER_ADMIN_FIXTURE } from "@/lib/superAdminFixture";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u-johan", email: "johan@0800becool.co.za" }, session: {}, loading: false }),
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

function renderConsole(props: Partial<React.ComponentProps<typeof AdminSuperConsolePage>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <AdminSuperConsolePage fixture={SUPER_ADMIN_FIXTURE} {...props} />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Super-Admin Console UI", () => {
  it("lists every fixture user with signup, last login, plan and status", () => {
    renderConsole();
    expect(screen.getByTestId("super-admin-console")).toBeInTheDocument();
    expect(screen.getByTestId("super-admin-search")).toBeInTheDocument();
    const table = screen.getByTestId("users-table");
    expect(within(table).getByText("Thabo Molefe")).toBeInTheDocument();
    expect(within(table).getByText("Pending Signup")).toBeInTheDocument();
    expect(within(table).getByText("No company")).toBeInTheDocument();
    expect(within(table).getAllByText("Never").length).toBeGreaterThan(0);
    expect(within(table).getByText("Blocked")).toBeInTheDocument();
    expect(within(table).getAllByText("Refund (Billing not wired yet)").length).toBeGreaterThan(0);
  });

  it("filters the user list from the global search bar", () => {
    renderConsole();
    fireEvent.change(screen.getByTestId("super-admin-search"), { target: { value: "Cape Air" } });
    const table = screen.getByTestId("users-table");
    expect(within(table).getByText("Thabo Molefe")).toBeInTheDocument();
    expect(within(table).queryByText("Johan Botha")).not.toBeInTheDocument();
  });

  it("opens a read-only company inspection with no mutation buttons", () => {
    renderConsole({ initialTab: "companies", initialInspectCompanyId: "c-cape" });
    expect(screen.getByTestId("view-as-banner")).toHaveTextContent("Read-only view of Cape Air Demo");
    const drawer = screen.getByTestId("view-as-drawer");
    expect(within(drawer).queryByText("Send password reset")).not.toBeInTheDocument();
    expect(within(drawer).queryByText("Suspend")).not.toBeInTheDocument();
    expect(within(drawer).getByText("Install lounge split · scheduled")).toBeInTheDocument();
  });

  it("shows kill-switches, error log, and the append-only audit tab", () => {
    const features = renderConsole({ initialTab: "features" });
    expect(screen.getByTestId("feature-flags")).toHaveTextContent("Mandy voice assistant");
    expect(screen.getByTestId("feature-flags")).toHaveTextContent("companies.mandy_enabled");
    features.unmount();

    const errors = renderConsole({ initialTab: "errors" });
    expect(screen.getByTestId("error-log")).toHaveTextContent("thabo.demo@example.test");
    expect(screen.getByTestId("error-log")).toHaveTextContent("Cape Air Demo");
    errors.unmount();

    renderConsole({ initialTab: "audit" });
    expect(screen.getByTestId("admin-audit-log")).toHaveTextContent("Append-only");
    expect(screen.getByTestId("admin-audit-log")).toHaveTextContent("user_block");
  });

  it("lists pending contractor applications for Johan to review", () => {
    renderConsole({ initialTab: "applications" });
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("Highveld Air Demo");
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("Gauteng · Johannesburg and Pretoria");
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("11–30");
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("Slow quoting");
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("pending");
    expect(screen.getByTestId("contractor-applications")).toHaveTextContent("does not create a company or open access");
  });

  it("shows the 6 vetting fields and a clickable website on the applicant card", () => {
    renderConsole({ initialTab: "applications" });
    const cards = screen.getAllByTestId("contractor-application-row");
    const highveld = cards.find((card) => card.textContent?.includes("Highveld Air Demo"));
    expect(highveld).toBeTruthy();
    expect(highveld).toHaveTextContent("2–3 teams");
    expect(highveld).toHaveTextContent("On the tools & quoting");
    expect(highveld).toHaveTextContent("5+ yrs");
    expect(highveld).toHaveTextContent("Residential splits · Service & repairs");
    expect(highveld).toHaveTextContent("Spreadsheets / PDF");
    expect(highveld).toHaveTextContent("Yes");
    const link = within(highveld as HTMLElement).getByTestId("contractor-application-website");
    expect(link).toHaveAttribute("href", "https://highveldair.example.test/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders dashes for legacy applications whose new vetting columns are null", () => {
    renderConsole({ initialTab: "applications" });
    const cards = screen.getAllByTestId("contractor-application-row");
    const legacy = cards.find((card) => card.textContent?.includes("Legacy Air Demo"));
    expect(legacy).toBeTruthy();
    expect(legacy).toHaveTextContent("Legacy Applicant");
    expect(within(legacy as HTMLElement).getByTestId("contractor-application-vetting")).toHaveTextContent("—");
    expect(within(legacy as HTMLElement).queryByTestId("contractor-application-website")).not.toBeInTheDocument();
  });
});
