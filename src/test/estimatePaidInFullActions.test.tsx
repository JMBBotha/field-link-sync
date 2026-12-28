import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoiceState = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));
const lockState = vi.hoisted(() => ({
  current: { can_edit: true, can_unlock: false, can_relock: false, can_variation: false, can_correct_client: false, state: "accepted_unlocked" } as Record<string, unknown>,
}));

vi.mock("@/lib/depositInvoice", async (orig) => ({
  ...(await orig<typeof import("@/lib/depositInvoice")>()),
  fetchQuoteInvoice: async () => invoiceState.current,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, session: {}, loading: false }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useCompanySettings", () => ({ useCompanySettings: () => ({ settings: {}, isLoading: false }) }));
vi.mock("@/hooks/useLivePreviewPref", () => ({ useLivePreviewPref: () => [false, () => {}], useIsWideScreen: () => false }));
vi.mock("@/lib/pdfBasketStore", () => ({ usePdfBasket: () => [[], () => {}] }));
vi.mock("@/hooks/useAssistantContextTracker", () => ({ useRegisterAssistantContext: () => {} }));
vi.mock("@/hooks/useQuoteLock", () => ({
  useQuoteLock: () => ({ lock: lockState.current, loading: false, refresh: () => {} }),
  isQuoteReadOnly: (s: { can_edit?: boolean } | null) => !!s && !s.can_edit,
}));
vi.mock("@/hooks/useCompanyWritable", () => ({ useCompanyWritable: () => ({ allowsEdit: true, blocked: false, status: "active" }) }));
vi.mock("@/hooks/useQuoteDocumentActions", () => ({
  useQuoteDocumentActions: () => ({
    busy: null, checkLabour: async () => true, handlePdf: async () => {}, handleSave: () => {}, handleSend: () => {}, handlePrint: () => {}, portals: null,
  }),
}));
vi.mock("@/components/quoting/useQuoteStaffActions", () => ({ useQuoteStaffActions: () => ({ itemsFor: () => [], dialogs: null }) }));
vi.mock("@/components/quoting/QuoteDeleteArchive", () => ({
  useQuoteDeleteArchive: () => ({ itemsFor: () => [], dialogs: null, isAdmin: true, unarchive: async () => {} }),
  ArchivedQuoteBanner: () => null,
}));
vi.mock("@/contexts/QuoteContext", () => ({
  QuoteProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePendingQuoteWrites: () => 0,
  useQuoteLoadBlocked: () => false,
  waitForQuoteWrites: async () => true,
}));
vi.mock("@/lib/convertQuoteToInvoice", () => ({ convertQuoteToInvoice: vi.fn(), buildQuoteLineItems: async () => [] }));
vi.mock("@/components/quoting/EstimateBuilder", () => ({ default: () => <div data-testid="estimate-builder">Show client view · Price list</div> }));
vi.mock("@/components/quoting/AcceptedWorkSection", () => ({ default: () => <div data-testid="accepted-work" /> }));
vi.mock("@/components/quoting/QuoteAcceptedLock", () => ({ default: () => null, lockHeadline: () => "Unlocked for editing (admin)" }));
vi.mock("@/components/quoting/QuoteSettingsPanel", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/quoting/QuoteDocumentsBox", () => ({ default: () => null }));
vi.mock("@/components/quoting/QuoteDrawingsBox", () => ({ default: () => null }));
vi.mock("@/components/quoting/QuoteOptionChip", () => ({ default: () => null }));
vi.mock("@/components/quoting/QuoteEmailSendBadge", () => ({ default: () => null }));
vi.mock("@/components/quoting/VoiceQuoteStrip", () => ({ default: () => null }));
vi.mock("@/components/mandy/MandyQuoteActions", () => ({ default: () => null }));
vi.mock("@/components/quoting/PaymentPlanPicker", () => ({ default: () => null }));
vi.mock("@/components/quoting/QuoteUnitCardsToggle", () => ({ default: () => null }));
vi.mock("@/components/quoting/ClientNoteBox", () => ({ default: () => null }));
vi.mock("@/components/documents/MarkSentManually", () => ({ MarkSentManuallyButton: () => null, SentManuallyBadge: () => null }));
vi.mock("@/components/quoting/QuoteActionBar", () => ({ default: () => <div data-testid="quote-action-bar" /> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: "q-0076", quote_number: "Q-2026-0076", status: "accepted", company_id: "c1",
              customer_name: "Paid Client", created_at: "2026-12-01T00:00:00Z", vat_rate: 0.15,
              subtotal: 18842.94, vat_amount: 2826.44, total: 21669.38, customers: { name: "Paid Client" },
            },
            error: null,
          }),
        }),
      }),
    }),
  },
}));

import AdminEstimateDetailPage from "@/pages/admin/AdminEstimateDetailPage";

const paidInvoice = {
  id: "inv-10034", invoice_number: "0010034", status: "paid",
  grand_total: 21669.38, amount_paid: 21669.38, remaining: 0, paid_date: "2026-12-18",
};
const depositOnlyInvoice = {
  id: "inv-dep", invoice_number: "0010099", status: "partially_paid",
  grand_total: 21669.38, deposit_amount: 15168.57, amount_paid: 15168.57, remaining: 6500.81,
};

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/admin/estimates/q-0076"]}>
        <Routes>
          <Route path="/admin/estimates/:id" element={<AdminEstimateDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  invoiceState.current = paidInvoice;
  lockState.current = { can_edit: true, can_unlock: false, can_relock: false, can_variation: false, can_correct_client: false, state: "accepted_unlocked" };
});

describe("estimate page Full builder on a settled accepted quote", () => {
  it("hides the top primary Full builder CTA when the accepted quote is paid in full", async () => {
    mount();
    await waitFor(() => expect(screen.getByText("Q-2026-0076")).toBeTruthy());
    await waitFor(() => expect(screen.queryByTestId("quote-edit-top")).toBeNull());
    expect(screen.queryByText("Full builder")).toBeNull();
    expect(screen.getByTestId("estimate-builder")).toHaveTextContent("Show client view");
    expect(screen.getByTestId("estimate-builder")).toHaveTextContent("Price list");
  });

  it("keeps Full builder when only the deposit is paid and a balance is still due", async () => {
    invoiceState.current = depositOnlyInvoice;
    mount();
    await waitFor(() => expect(screen.getByTestId("quote-edit-top")).toBeTruthy());
    expect(screen.getByTestId("quote-edit-top")).toHaveTextContent("Full builder");
  });
});
