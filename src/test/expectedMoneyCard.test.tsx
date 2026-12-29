import { describe, expect, it, vi } from "vitest";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AdminHomeScreen, YardViewScreen } from "@/components/v8/roleHome/screens";
import { MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
import { buildYardHome } from "@/lib/yardView";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Home must not touch the database"); }) },
}));

const NOW = new Date("2026-12-19T10:00:00+02:00");
const invoices: HomeInvoice[] = [
  { id: "sent-1", company_id: MASSAIR_CT_ID, status: "sent", sent_at: "2026-12-01", grand_total: 8000, notes: "DEPOSIT", invoice_number: "D-1", customer_name: "Sample client", expected_deposit_date: "2026-12-22" },
];

function model() {
  return buildYardHome({
    companyId: MASSAIR_CT_ID, now: NOW, invoices, jobs: [], leads: [], quotes: [],
    bankState: "ready",
    bank: {
      accounts: [{ id: "a", label: "FNB", account_ref: null, include: true, sort: 1 }],
      balances: [{ id: "b", account_id: "a", balance: 9631, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
    },
    booksState: "ready",
    books: { receipts: [], commitments: [], allocations: [] },
  });
}

function Home({ frosted, onAdd }: { frosted: boolean; onAdd?: (d: unknown) => Promise<void> }) {
  return (
    <AdminHomeScreen
      hideGreeting={frosted}
      hideJobsBeingDone={frosted}
      eyebrow="" title="Good morning, Johan"
      invoice={null} crew={[]} levels={[]} orders={[]} slices={[]}
      model={model()}
      onAddExpected={onAdd as never}
      onSlice={() => {}} onReview={() => {}} onInvoice={() => {}}
    />
  );
}

describe("Expected money on the frosted Admin Home", () => {
  it("puts 'Add expected money' in the Money coming in card and leaves the grid without a separate Expected money card", () => {
    render(<MemoryRouter><Home frosted /></MemoryRouter>);
    expect(screen.queryByTestId("expected-money-card")).toBeNull();
    const coming = screen.getByTestId("cf-coming-card");
    expect(within(coming).getByTestId("expected-add")).toHaveTextContent("Add expected money");
    expect(screen.getAllByTestId("expected-add")).toHaveLength(1);
    const grid = screen.getByTestId("stock-orders").parentElement!;
    expect(grid.className).toContain("rh-grid");
    const kids = [...grid.children];
    expect(kids[kids.length - 1].getAttribute("data-testid")).toBe("stock-orders");
  });

  it("opens the same add form and lists expected rows inside the Money coming in card", () => {
    const onAdd = vi.fn(async () => {});
    render(<MemoryRouter><Home frosted onAdd={onAdd} /></MemoryRouter>);
    const card = screen.getByTestId("cf-coming-card");
    expect(within(card).queryByTestId("expected-list")).toBeNull();
    fireEvent.click(within(card).getByTestId("expected-add"));
    const list = within(card).getByTestId("expected-list");
    expect(within(list).getByLabelText("Amount")).toBeInTheDocument();
    expect(within(list).getByTestId("expected-save")).toBeInTheDocument();
    expect(within(card).getByTestId("expected-add")).toHaveTextContent("Close");
  });

  it("keeps 'Add expected money' under the money cards on the older (non-frosted) Home and on Yard view", () => {
    const { unmount } = render(<MemoryRouter><Home frosted={false} /></MemoryRouter>);
    expect(screen.queryByTestId("expected-money-card")).toBeNull();
    expect(within(screen.getByTestId("yard-metrics")).getByTestId("expected-add")).toBeInTheDocument();
    expect(within(screen.getByTestId("cf-coming-card")).queryByTestId("expected-add")).toBeNull();
    unmount();
    render(
      <MemoryRouter>
        <YardViewScreen eyebrow="" title="Yard" invoice={null} model={model()} onReview={() => {}} onInvoice={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("expected-money-card")).toBeNull();
    expect(within(screen.getByTestId("yard-metrics")).getByTestId("expected-add")).toBeInTheDocument();
  });
});
