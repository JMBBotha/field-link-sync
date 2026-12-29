// Screenshot harness, dummy data only. No live call.
import "./index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { VanStockDesk } from "@/components/stock/VanStockDesk";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { cashProjectionSlices } from "@/lib/roleHome";
import { countAdminHome, MASSAIR_CT_ID } from "@/lib/adminHomeCount";
import type { VanBoard } from "@/lib/vanStock";
import "@/components/v8/roleHome/roleHome.css";

const board: VanBoard = {
  warehouse: { id: "wh", name: "Warehouse (Blackheath)", kind: "warehouse" },
  vans: [
    { id: "v1", name: "Van 1", kind: "van", assigned_profile_id: "t1", assigned_name: "Tech A" },
    { id: "v2", name: "Van 2", kind: "van", assigned_profile_id: null, assigned_name: null },
  ],
  warehouse_lines: [
    { stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", qty: 40 },
    { stock_item_id: "r32", item_label: "R32", stock_unit: "kg", qty: 11.3 },
    { stock_item_id: "br", item_label: "Brackets", stock_unit: "each", qty: 8 },
  ],
  van_lines: [
    { location_id: "v1", location_name: "Van 1", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 12, short: 18 },
    { location_id: "v1", location_name: "Van 1", stock_item_id: "r32", item_label: "R32", stock_unit: "kg", par_qty: 5, qty: 2, short: 3 },
    { location_id: "v1", location_name: "Van 1", stock_item_id: "br", item_label: "Brackets", stock_unit: "each", par_qty: 4, qty: 4, short: 0 },
    { location_id: "v2", location_name: "Van 2", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 30, short: 0 },
  ],
  top_up: [
    { location_id: "v1", location_name: "Van 1", stock_item_id: "cu14", item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30, qty: 12, short: 18, warehouse_qty: 40 },
    { location_id: "v1", location_name: "Van 1", stock_item_id: "r32", item_label: "R32", stock_unit: "kg", par_qty: 5, qty: 2, short: 3, warehouse_qty: 11.3 },
  ],
  techs: [{ id: "t1", name: "Tech A" }],
};

function DialogOpener() {
  if (typeof document !== "undefined") {
    queueMicrotask(() => (document.querySelector("[data-testid=move-from-warehouse]") as HTMLButtonElement | null)?.click());
  }
  return null;
}

const view = new URLSearchParams(location.search).get("v") || "vans";
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const counts = countAdminHome({ companyId: MASSAIR_CT_ID, now: new Date("2026-12-29T10:00:00+02:00"), invoices: [] });

function App() {
  if (view === "home") {
    return (
      <div className="p-3">
        <AdminHomeScreen
          eyebrow="TUESDAY, 29 DEC"
          title="Good morning, Johan"
          companyName="Massair CT"
          invoice={null}
          crew={[]}
          levels={[]}
          orders={[]}
          slices={cashProjectionSlices(counts)}
          model={null}
          vansToTopUp={2}
          poolOnHand="R71 000"
          onSlice={() => {}}
          onReview={() => {}}
          onInvoice={() => {}}
        />
      </div>
    );
  }
  const tab = view === "topup" || view === "dialog" || view === "warehouse" ? (view === "dialog" ? "topup" : view) : "vans";
  return (
    <div className="mx-auto max-w-3xl p-4">
      <VanStockDesk companyId={MASSAIR_CT_ID} fixture={board} startTab={tab} />
      {view === "dialog" && <DialogOpener />}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}>
    <MemoryRouter>
      <App />
    </MemoryRouter>
  </QueryClientProvider>,
);
