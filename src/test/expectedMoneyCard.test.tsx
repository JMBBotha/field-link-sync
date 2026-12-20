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
import { countAdminHome, MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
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
  const counts = countAdminHome({ companyId: MASSAIR_CT_ID, now: NOW, invoices });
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

describe("Expected money card on the frosted Admin Home (Johan 19 Dec 2026)", () => {
  it("moves 'Add expected money' out from under Cash & balance into its own card beside Stock orders this week", () => {
    render(<MemoryRouter><Home frosted /></MemoryRouter>);
    const strip = screen.getByTestId("yard-metrics");
    expect(within(strip).queryByTestId("expected-add")).toBeNull();
    const card = screen.getByTestId("expected-money-card");
    expect(within(card).getByText("Expected money")).toBeInTheDocument();
    expect(within(card).getByTestId("expected-add")).toHaveTextContent("Add expected money");
    expect(screen.getAllByTestId("expected-add")).toHaveLength(1);
    // Grid order: Jobs being done today, Open leads, Material & stock levels, Stock orders this week, Expected money.
    const grid = card.parentElement!;
    expect(grid.className).toContain("rh-grid");
    const kids = [...grid.children];
    expect(kids.indexOf(card)).toBe(kids.length - 1);
    expect(kids[kids.length - 2].getAttribute("data-testid")).toBe("stock-orders");
  });

  it("opens the same add form and lists expected rows inside the card", () => {
    const onAdd = vi.fn(async () => {});
    render(<MemoryRouter><Home frosted onAdd={onAdd} /></MemoryRouter>);
    const card = screen.getByTestId("expected-money-card");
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
