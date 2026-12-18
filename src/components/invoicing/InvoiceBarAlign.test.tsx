import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ExpectedFinalPaymentField } from "./ExpectedFinalPaymentField";
import { InvoiceDueDateEdit } from "./InvoiceDueDateEdit";

// Johan 18 Dec 2026: the bars above the invoice must line up with the invoice sheet,
// which is max-w-[820px] and centred (InvoiceDocument).
describe("invoice bars line up with the invoice sheet", () => {
  it("gives Expected final payment the invoice width and lays it out in a row on wider screens", () => {
    render(<ExpectedFinalPaymentField preview invoice={{ id: "inv-045", status: "sent", issue_date: "2026-11-13", expected_final_payment_date: null }} />);
    const card = screen.getByTestId("expected-final-payment");
    expect(card.className).toContain("max-w-[820px]");
    expect(card.className).toContain("w-full");
    expect(card.className).toContain("mx-auto");
    expect(card.className).not.toContain("max-w-3xl");
    expect(card.className).toContain("sm:flex-row");
    expect(card.className).toContain("sm:justify-between");
  });

  it("gives the Due / Edit invoice row the invoice width", () => {
    render(<InvoiceDueDateEdit invoice={{ id: "inv-045", due_date: "2026-11-20" }} />);
    const row = screen.getByTestId("due-date-edit");
    expect(row.className).toContain("max-w-[820px]");
    expect(row.className).toContain("w-full");
    expect(row.className).not.toContain("max-w-3xl");
  });
});
