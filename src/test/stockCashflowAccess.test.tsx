import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, Navigate, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cashHealthFixture, cashHealthFixtureActions } from "@/lib/cashHealthFixture";
import { v8Primary } from "@/components/v8/v8Nav";

const COMPANY = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";

const rpcState = vi.hoisted(() => ({
  companyDelayMs: 0,
  cfOkDelayMs: 0,
  companyError: false,
  cfOk: true as boolean | null,
  cfOkError: false,
  enabled: true,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "admin-1" }, session: { user: { id: "admin-1" } }, loading: false }),
}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

vi.mock("@/hooks/useCashHealth", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useCashHealth")>("@/hooks/useCashHealth");
  return {
    ...actual,
    useCashHealth: () => ({ data: cashHealthFixture, actions: cashHealthFixtureActions, isError: false }),
  };
});

vi.mock("@/integrations/supabase/client", () => {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    supabase: {
      rpc: async (name: string) => {
        if (name === "caller_company_id") {
          if (rpcState.companyDelayMs) await delay(rpcState.companyDelayMs);
          if (rpcState.companyError) return { data: null, error: { message: "permission denied for function caller_company_id" } };
          return { data: COMPANY, error: null };
        }
        if (name === "_cf_ok") {
          if (rpcState.cfOkDelayMs) await delay(rpcState.cfOkDelayMs);
          if (rpcState.cfOkError) return { data: null, error: { message: "rpc failed" } };
          return { data: rpcState.cfOk, error: null };
        }
        if (name === "cashflow_data") return { data: {}, error: null };
        return { data: null, error: null };
      },
      from: (table: string) => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            if (table === "cf_settings") return { data: { enabled: rpcState.enabled, company_id: COMPANY }, error: null };
            if (table === "company_settings") return { data: { default_deposit_percentage: 70 }, error: null };
            return { data: null, error: null };
          },
        };
        return chain;
      },
    },
  };
});

import AdminCashHealthPage from "@/pages/admin/AdminCashHealthPage";
import AdminCashflowPage from "@/pages/admin/AdminCashflowPage";

function Loc() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname + loc.search}</div>;
}

function show(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Loc />
        <Routes>
          <Route path="/admin/inventory" element={<Navigate to="/admin/cash-health?tab=stock" replace />} />
          <Route path="/admin/cash-health" element={<AdminCashHealthPage />} />
          <Route path="/admin/cashflow" element={<AdminCashflowPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Stock menu cash-flow access", () => {
  beforeEach(() => {
    cleanup();
    rpcState.companyDelayMs = 0;
    rpcState.cfOkDelayMs = 0;
    rpcState.companyError = false;
    rpcState.cfOk = true;
    rpcState.cfOkError = false;
    rpcState.enabled = true;
  });
  afterEach(() => cleanup());

  it("pins Stock to cash-health, including the old inventory address", () => {
    expect(v8Primary("admin").find((l) => l.label === "Stock")?.path).toBe("/admin/cash-health?tab=stock");
    expect(v8Primary("owner").find((l) => l.label === "Stock")?.path).toBe("/admin/cash-health?tab=stock");
  });

  it("opens Stock for an admin when _cf_ok is true, even if the access RPCs are slow", async () => {
    rpcState.companyDelayMs = 30;
    rpcState.cfOkDelayMs = 30;
    show("/admin/inventory");
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("cash-health-page")).toBeInTheDocument());
    expect(screen.getByTestId("loc").textContent).toBe("/admin/cash-health?tab=stock");
    expect(screen.getByTestId("cash-stock")).toBeInTheDocument();
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
  });

  it("keeps Stock on cash-health when cash-flow health is switched off", async () => {
    rpcState.enabled = false;
    show("/admin/cash-health?tab=stock");
    await waitFor(() => expect(screen.getByTestId("cash-stock")).toBeInTheDocument());
    expect(screen.getByTestId("loc").textContent).toBe("/admin/cash-health?tab=stock");
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
  });

  it("does not treat a failed caller_company_id lookup as 'not an owner or admin'", async () => {
    rpcState.companyError = true;
    show("/admin/cash-health?tab=stock");
    await waitFor(() => expect(screen.getByText(/Couldn't check whether you can open Stock/)).toBeInTheDocument());
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
    expect(screen.getByTestId("loc").textContent).toBe("/admin/cash-health?tab=stock");
  });

  it("does not treat a failed _cf_ok lookup as a settled deny for an admin Stock visit", async () => {
    rpcState.cfOkError = true;
    show("/admin/inventory");
    await waitFor(() => expect(screen.getByText(/Couldn't check whether you can open Stock/)).toBeInTheDocument());
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
    expect(screen.getByTestId("loc").textContent).toContain("/admin/cash-health");
  });

  it("still denies Stock when the server says the caller is not an owner or admin", async () => {
    rpcState.cfOk = false;
    show("/admin/cash-health?tab=stock");
    await waitFor(() => expect(screen.getByText("Only owners and admins can see stock.")).toBeInTheDocument());
    expect(screen.getByTestId("loc").textContent).toBe("/admin/cash-health?tab=stock");
  });

  it("lets an admin open cash flow when _cf_ok is true", async () => {
    show("/admin/cashflow");
    await waitFor(() => expect(screen.getByTestId("cashflow-page")).toBeInTheDocument());
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
  });

  it("does not deny cash flow while the owner/admin check is still running", async () => {
    rpcState.cfOkDelayMs = 40;
    show("/admin/cashflow");
    expect(screen.queryByText("Only owners and admins can see cash flow.")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("cashflow-page")).toBeInTheDocument());
  });
});
