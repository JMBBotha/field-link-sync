import { describe, expect, it, vi, beforeEach } from "vitest";

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const QUOTES = [
  { id: "d1", quote_number: "Q-D1", status: "draft", created_at: "2026-12-10T08:00:00Z", total: 100, customers: { name: "Draft One" } },
  { id: "d2", quote_number: "Q-D2", status: "draft", created_at: "2026-12-09T08:00:00Z", total: 200, customers: { name: "Draft Two" } },
  { id: "s1", quote_number: "Q-S1", status: "sent", created_at: "2026-12-08T08:00:00Z", total: 300, customers: { name: "Sent One" } },
  { id: "a1", quote_number: "Q-A1", status: "accepted", created_at: "2026-12-07T08:00:00Z", total: 400, customers: { name: "Accepted One" } },
  { id: "p1", quote_number: "Q-P1", status: "paid", created_at: "2026-12-06T08:00:00Z", total: 500, customers: { name: "Paid One" } },
];

function chain(table: string) {
  const data = table === "quotes" ? QUOTES : [];
  const result = Promise.resolve({ data, error: null });
  const c: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") return result.then.bind(result);
      if (prop === "maybeSingle" || prop === "single") return async () => ({ data: null, error: null });
      return () => c;
    },
  });
  return c;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => chain(table),
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: { getUser: async () => ({ data: { user: { id: "admin" } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    storage: { from: () => ({}) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin" }, session: {}, loading: false }) }));
vi.mock("@/hooks/useRole", () => ({ useRole: () => ({ isAdmin: true, isDispatcher: false, isOwner: true, roles: ["admin"], loading: false }) }));

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import QuotesList from "@/components/quoting/QuotesList";

function renderList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <QuotesList onCreateNew={() => {}} onEditQuote={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function select(refs: string[]) {
  await waitFor(() => expect(screen.getAllByLabelText("Select Q-D1").length).toBeGreaterThan(0));
  for (const ref of refs) fireEvent.click(screen.getAllByLabelText("Select " + ref)[0]);
}

beforeEach(() => vi.clearAllMocks());

const btn = () => screen.getByTestId("quotes-mark-sent");

describe("Quotes bulk Mark sent button", () => {
  it("is disabled and does not open the modal when none of the selected quotes are drafts", async () => {
    renderList();
    await select(["Q-S1", "Q-A1", "Q-P1"]);
    expect(btn()).toBeDisabled();
    expect(screen.getByTestId("quotes-mark-sent-wrap")).toHaveAttribute(
      "title",
      "None of the selected quotes are drafts. They are already sent, accepted, or paid.",
    );
    fireEvent.click(btn());
    expect(screen.queryByTestId("quotes-mark-dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(/quotes? as sent\?/)).not.toBeInTheDocument();
  });

  it("stays enabled for a mixed selection and opens the modal with the eligible and skipped counts", async () => {
    renderList();
    await select(["Q-D1", "Q-S1", "Q-A1"]);
    expect(btn()).toBeEnabled();
    fireEvent.click(btn());
    const dialog = await screen.findByTestId("quotes-mark-dialog");
    expect(dialog).toHaveTextContent("Mark 1 quote as sent?");
    expect(dialog).toHaveTextContent("2 already sent, accepted, or paid were skipped.");
    expect(screen.getByTestId("bulk-mark-confirm")).toBeEnabled();
  });

  it("stays enabled and works normally when every selected quote is a draft", async () => {
    renderList();
    await select(["Q-D1", "Q-D2"]);
    expect(btn()).toBeEnabled();
    fireEvent.click(btn());
    const dialog = await screen.findByTestId("quotes-mark-dialog");
    expect(dialog).toHaveTextContent("Mark 2 quotes as sent?");
    expect(dialog).not.toHaveTextContent("skipped");
    expect(screen.getByTestId("bulk-mark-confirm")).toBeEnabled();
  });

  it("becomes enabled again when a draft is added to an all-sent selection", async () => {
    renderList();
    await select(["Q-S1", "Q-P1"]);
    expect(btn()).toBeDisabled();
    await select(["Q-D2"]);
    expect(btn()).toBeEnabled();
    fireEvent.click(btn());
    expect(await screen.findByTestId("quotes-mark-dialog")).toHaveTextContent("Mark 1 quote as sent?");
  });
});
