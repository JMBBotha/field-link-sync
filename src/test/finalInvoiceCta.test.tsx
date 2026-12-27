import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FinalInvoiceCTA from "@/components/invoicing/FinalInvoiceCTA";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("FinalInvoiceCTA", () => {
  it("shows a calm retention wait instead of Send final invoice", () => {
    render(
      <MemoryRouter>
        <FinalInvoiceCTA step={{ invoiceId: "inv-88", invoiceNumber: "0010006", balance: 3821.33, kind: "waiting_retention", jobDone: true }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("final-invoice-retention")).toHaveTextContent("Waiting on retention");
    expect(screen.queryByTestId("final-invoice-cta")).toBeNull();
    expect(screen.queryByText(/Send final invoice/i)).toBeNull();
    expect(screen.queryByText(/job done, deposit paid/i)).toBeNull();
  });

  it("still shows Send final invoice when a real balance remains", () => {
    render(
      <MemoryRouter>
        <FinalInvoiceCTA step={{ invoiceId: "a", invoiceNumber: "INV-042", balance: 6412.2, kind: "send_balance", jobDone: true }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("final-invoice-cta")).toHaveTextContent("Send final invoice");
    expect(screen.getByText(/job done, deposit paid/i)).toBeInTheDocument();
  });
});
