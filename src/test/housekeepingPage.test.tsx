import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useUserCompanyId", () => ({ useUserCompanyId: () => ({ companyId: "ct-company" }) }));
vi.mock("@/lib/housekeepingLoad", () => ({
  loadHousekeeping: async () => ({
    summary: {
      companyId: "ct-company",
      totalOpen: 2,
      buckets: [
        { key: "unlinked_docs", label: "Unlinked supplier delivery notes and invoices", count: 1, amount: 0, items: [{ id: "d1", title: "delivery_note DN-1", href: "/admin/supplier-docs?doc=d1&filter=unlinked" }] },
        { key: "unallocated_bank", label: "Unallocated bank lines", count: 1, amount: 250, items: [{ id: "b1", title: "EFT", amount: 250, href: "/admin/bank" }] },
      ],
    },
    trend: [{ date: "2026-12-26", total: 3 }, { date: "2026-12-27", total: 2 }],
  }),
}));

import AdminHousekeepingPage from "@/pages/admin/AdminHousekeepingPage";

describe("housekeeping page rendering", () => {
  beforeAll(() => {
    (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });
  it("shows company hole counts, trend chart, and fix links", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><AdminHousekeepingPage /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByTestId("housekeeping-page")).toBeTruthy();
    expect(screen.getByText("No Open Holes")).toBeTruthy();
    expect(await screen.findByTestId("housekeeping-total")).toHaveTextContent("2");
    expect(screen.getByTestId("housekeeping-trend")).toBeTruthy();
    expect(screen.getByTestId("hole-unlinked_docs")).toHaveTextContent("Unlinked supplier");
    expect(screen.getByText("Unlinked supplier docs")).toBeTruthy();
    expect(screen.getByText("Open Bank")).toBeTruthy();
  });
});
