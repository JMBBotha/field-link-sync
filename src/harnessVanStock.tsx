// Screenshot harness, dummy data only. No live call.
import "./index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { VanStockDesk } from "@/components/stock/VanStockDesk";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { cashProjectionSlices } from "@/lib/roleHome";
import { countAdminHome, MASSAIR_CT_ID } from "@/lib/adminHomeCount";
import { DEFAULT_VAN_PARS, type VanBoard, type VanLine } from "@/lib/vanStock";
import "@/components/v8/roleHome/roleHome.css";

const shown = DEFAULT_VAN_PARS.filter((p) =>
  ["Copper pipe 1/4", "Copper pipe 3/8", "Aluminium pipe 1/4", "Insulation 1/4 × 3/8", "Flare nut 1/4", "Cantilever bracket 450", "R32", "R410A", "Condensate pump SP1000E", "Cabtyre 3 core", "Trunking 100 × 40", "Trunking 40 × 40", "Trunking stop end 100 × 40", "Insulation tape black"].includes(p.item_label),
);
const vanQty = (label: string, par: number) => (label === "Copper pipe 1/4" ? 12 : label === "R32" ? 2 : par);
const vanLines: VanLine[] = shown.flatMap((p) => (["v1", "v2"] as const).map((van) => {
  const qty = van === "v1" ? vanQty(p.item_label, p.par_qty) : p.par_qty;
  return {
    location_id: van, location_name: van === "v1" ? "Van 1" : "Van 2", stock_item_id: p.item_label,
    item_label: p.item_label, stock_unit: p.stock_unit, par_qty: p.par_qty, qty, short: Math.max(0, p.par_qty - qty),
    spec: p.spec, category: p.category, pack_size: p.pack_size, pack_label: p.pack_label, supplier_ref: p.supplier_ref,
  };
}));
const board: VanBoard = {
  warehouse: { id: "wh", name: "Warehouse (Blackheath)", kind: "warehouse" },
  vans: [
    { id: "v1", name: "Van 1", kind: "van", assigned_profile_id: "t1", assigned_name: "Tech A" },
    { id: "v2", name: "Van 2", kind: "van", assigned_profile_id: null, assigned_name: null },
  ],
  warehouse_lines: shown.map((p) => ({
    stock_item_id: p.item_label, item_label: p.item_label, stock_unit: p.stock_unit,
    qty: p.item_label === "Copper pipe 1/4" ? 40 : p.pack_size,
    spec: p.spec, category: p.category, pack_size: p.pack_size, pack_label: p.pack_label, supplier_ref: p.supplier_ref,
  })),
  van_lines: vanLines,
  top_up: vanLines.filter((l) => l.location_id === "v1" && l.short > 0).map((l) => ({ ...l, warehouse_qty: l.item_label === "Copper pipe 1/4" ? 40 : 9.5 })),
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
