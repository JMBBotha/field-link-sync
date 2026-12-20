/** Screenshot harness. House 88 sample figures. Preview taps do not write live books. */
import "./index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { BalanceDueBlock } from "@/components/invoicing/BalanceDueBlock";
import { HouseCard } from "@/components/projects/ProjectView";
import { HouseExpectedDates } from "@/components/projects/HouseExpectedDates";
import { houseStatus, type HouseMoney, type ProjectHouse, type ProjectStep } from "@/lib/projectTracker";

const invoiceId = "house-88";
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, enabled: false } } });
qc.setQueryData(["invoice-balance", invoiceId], {
  invoice_id: invoiceId, invoice_number: "0010006", status: "partially_paid", total: 76426.79, is_balance: true,
  deposit_amount: 38213.4, deposit_paid: 38213.4, deposit_paid_at: "2026-11-01", paid_total: 72605.46, balance: 3821.33,
  job_id: "j88", job_status: "scheduled", install_at: "2026-11-03T09:00:00Z", job_done: null,
  due: null, due_manual: false, waiting: true, stored_due: "2026-12-01", days: null, terms_basis: "completion", terms_days: 30,
  reminder_due: false, followup_id: null, followup_status: null, followup_step: null,
  can_edit_install: false, can_edit_due: true, is_admin: true,
});
qc.setQueryData(["invoice-house", invoiceId], "House 88");
qc.setQueryData(["invoice-balance-extras", invoiceId], {
  due_date: "2026-12-01", due_date_source: "manual", expected_deposit_date: "2026-11-01", expected_final_date: null, expected_retention_date: null,
  project_house: { steps: ["first_fit", "piping", "units", "commissioning"].map((step_key) => ({ step_key, done: true })) },
});
qc.setQueryData(["invoice-reminder-state", invoiceId, 3821.33], { due: false, calmLabel: null });

const step = (key: string, done: boolean): ProjectStep => ({ id: key, step_key: key, label: key, rate: 0, sort_order: 0, done, paid: false });
const house: ProjectHouse = {
  id: "h88", house_no: "88", phase_id: null, po_number: "ADV3695", make: "AVEC", unit_sizes: null,
  units_ordered: 0, units_received: 0, ready_for_aircon: false, ready_for_aircon_at: null,
  status_override: null, notes: null,
  steps: ["first_fit", "piping", "units", "commissioning"].map((k) => step(k, true)),
};
const money: HouseMoney = {
  invoiced: 76426.79, paid: 72605.46, invoiceCount: 1, invoiceNumbers: ["0010006"],
  invoices: [{
    id: invoiceId, number: "0010006", total: 76426.79, paid: 72605.46, sent_at: "2026-10-12T08:00:00Z",
    expected_deposit_date: "2026-11-01", expected_final_date: null, expected_retention_date: null,
    due_date: "2026-12-01", due_date_source: "manual",
  }],
};

function Harness() {
  return (
    <main className="mx-auto min-h-screen max-w-md bg-white p-3 text-slate-900">
      <Toaster />
      <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">Demo harness. House 88 sample figures. Dates on this page are preview only.</p>
      <BalanceDueBlock invoiceId={invoiceId} ownerStrip previewDates onRecordPayment={() => undefined} />
      <section className="mt-4 rounded-2xl border p-3" data-testid="house-info-card">
        <h2 className="mb-2 text-sm font-semibold">House info card</h2>
        <HouseCard h={house} status={houseStatus(house, money)} money={money} previewDates onOpen={() => undefined} />
        <div className="mt-3 rounded-xl border p-3">
          <div className="mb-1 text-sm font-semibold">House 88 invoice dates</div>
          <HouseExpectedDates money={money} preview />
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}>
    <MemoryRouter>
      <Harness />
    </MemoryRouter>
  </QueryClientProvider>,
);
