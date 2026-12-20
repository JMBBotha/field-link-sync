// Screenshot harness. House 88 figures only. Nothing is written to the live books.
import "./index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BalanceDueBlock } from "@/components/invoicing/BalanceDueBlock";

const invoiceId = "house-88";
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
qc.setQueryData(["invoice-balance", invoiceId], {
  invoice_id: invoiceId, invoice_number: "0010006", status: "partially_paid", total: 76426.79, is_balance: true,
  deposit_amount: 38213.4, deposit_paid: 38213.4, deposit_paid_at: "2026-11-01", paid_total: 72605.46, balance: 3821.33,
  job_id: "j88", job_status: "scheduled", install_at: "2026-11-03T09:00:00Z", job_done: null,
  due: null, due_manual: false, waiting: true, stored_due: "2026-12-01", days: null, terms_basis: "completion", terms_days: 30,
  reminder_due: false, followup_id: null, followup_status: null, followup_step: null,
  can_edit_install: false, can_edit_due: false, is_admin: true,
});
qc.setQueryData(["invoice-house", invoiceId], "House 88");
qc.setQueryData(["invoice-balance-extras", invoiceId], {
  due_date: "2026-12-01", due_date_source: "manual", expected_final_date: null,
  notes: "HOUSE 88 - AVEC",
  project_house: { steps: ["first_fit", "piping", "units", "commissioning"].map((step_key) => ({ step_key, done: true })) },
});
qc.setQueryData(["invoice-reminder-state", invoiceId, 3821.33], { due: false, calmLabel: null });

function Harness() {
  return (
    <main className="mx-auto min-h-screen max-w-md bg-white p-3 text-slate-900">
      <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">Demo harness. House 88 sample figures. No live payment is recorded.</p>
      <BalanceDueBlock invoiceId={invoiceId} ownerStrip onRecordPayment={() => undefined} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}>
    <Harness />
  </QueryClientProvider>,
);
