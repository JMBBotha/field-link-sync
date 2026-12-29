import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
import { BalanceDueBlock } from "@/components/invoicing/BalanceDueBlock";

const house88 = {
  invoice_id: "0010006", invoice_number: "0010006", status: "partially_paid", total: 76426.79, is_balance: true,
  deposit_amount: 38213.4, deposit_paid: 38213.4, deposit_paid_at: "2026-11-01", paid_total: 72605.46, balance: 3821.33,
  job_id: "j88", job_status: "completed", install_at: "2026-11-04T07:00:00Z", job_done: "2026-11-04",
  due: "2026-11-04", due_manual: false, waiting: false, stored_due: "2026-11-04", days: 55, terms_basis: null, terms_days: null,
  reminder_due: true, followup_id: null, followup_status: null, followup_step: null,
  can_edit_install: false, can_edit_due: true, is_admin: true,
};

function mount(extras: Record<string, unknown>, reminder: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["invoice-balance", "0010006"], house88);
  qc.setQueryData(["invoice-balance-extras", "0010006"], extras);
  qc.setQueryData(["invoice-reminder-state", "0010006", 3821.33], reminder);
  qc.setQueryData(["invoice-house", "0010006"], "House 88");
  return render(
    <QueryClientProvider client={qc}>
      <BalanceDueBlock ownerStrip invoiceId="0010006" onRecordPayment={() => {}} />
    </QueryClientProvider>,
  );
}

describe("House 88 retention banner", () => {
  it("hides unpaid-after-completion and Send reminder while retention is held until 1 Feb 2027", () => {
    mount(
      { due_date: "2026-12-01", due_date_source: "manual", expected_retention_date: "2027-02-01", issue_date: "2026-10-12", notes: "Retention held", payments: [] },
      { due: false, reason: "expected_later", calmLabel: "Retention R 3 821,33 held until 1 Feb 2027" },
    );
    expect(screen.queryByTestId("reminder-alert")).toBeNull();
    expect(screen.queryByText(/Still unpaid/)).toBeNull();
    expect(screen.queryByTestId("strip-send-reminder")).toBeNull();
    expect(screen.queryByTestId("balance-send-reminder")).toBeNull();
    expect(screen.getByTestId("strip-add-payment")).toBeTruthy();
    expect(screen.getByTestId("invoice-owing-strip")).toHaveTextContent("Retention R 3 821,33 held until 1 Feb 2027");
    expect(screen.getByTestId("balance-reminder-calm")).toHaveTextContent("Retention R 3 821,33 held until 1 Feb 2027");
  });

  it("shows retention overdue and Send reminder after the retention date", () => {
    mount(
      { due_date: "2026-12-01", due_date_source: "manual", expected_retention_date: "2026-12-01", issue_date: "2026-10-12", notes: "Retention held", payments: [] },
      { due: true, reason: "overdue", calmLabel: null },
    );
    expect(screen.getByTestId("reminder-alert")).toHaveTextContent("Retention overdue since 1 Dec 2026");
    expect(screen.getByTestId("strip-send-reminder")).toBeTruthy();
    expect(screen.queryByText(/Still unpaid/)).toBeNull();
  });
});
