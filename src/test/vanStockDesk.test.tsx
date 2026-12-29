import { describe, expect, it, vi } from "vitest";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { VanStockDesk } from "@/components/stock/VanStockDesk";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { ADMIN_HOME_ROUTES, cashProjectionSlices } from "@/lib/roleHome";
import { countAdminHome, MASSAIR_CT_ID } from "@/lib/adminHomeCount";
import type { VanBoard } from "@/lib/vanStock";

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

const board: VanBoard = {
  warehouse: { id: "wh", name: "Warehouse (Blackheath)", kind: "warehouse" },
  vans: [
    { id: "v1", name: "Van 1", kind: "van", assigned_profile_id: null, assigned_name: null },
    { id: "v2", name: "Van 2", kind: "van", assigned_profile_id: null, assigned_name: null },
  ],
  warehouse_lines: [{ stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", qty: 40, spec: "Soft drawn, 15 m coil", category: "Pipe", pack_label: "15 m coil", supplier_ref: "Sir Air" }],
  van_lines: [
    { location_id: "v1", location_name: "Van 1", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 10, short: 20, spec: "Soft drawn, 15 m coil", category: "Pipe", pack_label: "15 m coil", supplier_ref: "Sir Air" },
    { location_id: "v1", location_name: "Van 1", stock_item_id: "cu38", item_label: "Copper pipe 3/8", stock_unit: "m", par_qty: 36, qty: 36, short: 0, spec: "Soft drawn, 18 m coil", category: "Pipe", pack_label: "18 m coil", supplier_ref: "Sir Air" },
    { location_id: "v2", location_name: "Van 2", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 30, short: 0, spec: "Soft drawn, 15 m coil", category: "Pipe", pack_label: "15 m coil", supplier_ref: "Sir Air" },
  ],
  top_up: [
    { location_id: "v1", location_name: "Van 1", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 10, short: 20, warehouse_qty: 40, spec: "Soft drawn, 15 m coil", category: "Pipe", pack_label: "15 m coil", supplier_ref: "Sir Air" },
  ],
  techs: [{ id: "t1", name: "Tech A" }],
};

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

describe("van stock desk", () => {
  it("shows van levels, warehouse, and a top-up move", () => {
    wrap(<VanStockDesk companyId={MASSAIR_CT_ID} fixture={board} startTab="vans" />);
    expect(screen.getByTestId("van-stock-desk")).toBeInTheDocument();
    expect(screen.getByTestId("van-pick-van-1")).toBeInTheDocument();
    expect(screen.getByText("Copper pipe 1/4")).toBeInTheDocument();
    expect(screen.getByText("Copper pipe 3/8")).toBeInTheDocument();
    expect(screen.getByTestId("van-cat-Pipe")).toBeInTheDocument();
    expect(screen.getByText(/Soft drawn, 15 m coil · unit m · Sir Air/)).toBeInTheDocument();
    expect(screen.getByText(/Soft drawn, 18 m coil · unit m · Sir Air/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("van-tab-warehouse"));
    expect(screen.getByTestId("van-warehouse")).toHaveTextContent("Warehouse (Blackheath)");
    fireEvent.click(screen.getByTestId("van-tab-topup"));
    expect(screen.getByTestId("van-topup")).toHaveTextContent("Van 1 · Copper pipe 1/4");
    fireEvent.click(screen.getAllByTestId("move-from-warehouse")[0]);
    expect(screen.getByTestId("van-transfer-dialog")).toHaveTextContent("Move from warehouse");
  });
});

describe("Admin Home vans line", () => {
  it("shows one Vans to top up line", () => {
    const counts = countAdminHome({ companyId: MASSAIR_CT_ID, now: new Date("2026-12-19T10:00:00+02:00"), invoices: [] });
    wrap(
      <AdminHomeScreen
        eyebrow="SATURDAY, 19 DEC"
        title="Good morning, Johan"
        companyName="Massair CT"
        invoice={null}
        crew={[]}
        levels={[]}
        orders={[]}
        slices={cashProjectionSlices(counts)}
        model={null}
        vansToTopUp={2}
        onSlice={() => {}}
        onReview={() => {}}
        onInvoice={() => {}}
        stockHref={ADMIN_HOME_ROUTES.stock}
      />,
    );
    const line = screen.getByTestId("vans-to-top-up");
    expect(line).toHaveTextContent("Vans to top up");
    expect(line).toHaveTextContent("2 lines below par");
    expect(line).toHaveAttribute("href", ADMIN_HOME_ROUTES.vanTopUp);
  });
});
