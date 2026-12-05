import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "fs";
import InvoiceDocument from "@/components/invoicing/InvoiceDocument";

/** Invoice PDF pagination (Johan 5 Dec 2026, invoice 0010028: 5 pages with half-empty and blank ones). */
const profile = { legal_name: "Massair CT (Pty) Ltd", trading_name: "0800-BE-COOL", vat_number: "4630313080", phone: "(021) 802 2889", email: "info@0800becool.co.za", address_lines: ["9A Cabernet Road"], bank_name: "FNB", account_number: "63226563591", branch_code: "250 655", account_type: "Cheque" } as any;

function renderInvoice() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <InvoiceDocument
        invoiceNumber="0010028" status="sent" issueDate="2026-12-04" dueDate="2026-12-11" customerName="Client"
        items={[{ description: "Unit", quantity: 1, unit_price: 100, amount: 100, line_name: "Unit", room_label: "Lounge" }]}
        subtotal={100} taxRate={15} taxAmount={15} grandTotal={115} profile={profile}
        termsCompany={{ companyName: "Massair CT (Pty) Ltd", bankName: "FNB", accountNumber: "63226563591" }}
      />
    </QueryClientProvider>,
  ).container;
}

describe("invoice PDF pagination markers", () => {
  it("keeps the last line with the totals, but not the whole closing cards block (it left page 1 half empty)", () => {
    const c = renderInvoice();
    expect(c.querySelector("[data-testid='estimate-totals']")?.getAttribute("data-pdf-keep-group")).toBe("quote-close");
    expect(c.querySelector("[data-testid='doc-closing']")?.hasAttribute("data-pdf-keep-group")).toBe(false);
    // every closing card is still kept whole
    expect(c.querySelectorAll("[data-testid='doc-closing'] [data-pdf-keep]").length).toBeGreaterThanOrEqual(3);
  });
  it("terms are not given a forced page break of their own", () => {
    const c = renderInvoice();
    expect(c.querySelector("[data-pdf-terms-page]")?.hasAttribute("data-pdf-break-before")).toBe(false);
  });
  it("PDF builder asks the terms packer to leave room for the sign-off and skips breaks that leave a page under half full", () => {
    const src = readFileSync("src/lib/documentPdf.ts", "utf8");
    expect(src).toMatch(/reflowTermsForPdf\(captureElement, pagePx, closingReservePx\)/);
    expect(src).toMatch(/forcedCuts, 8, keepRanges, 0\.5\)/);
  });
  it("invoice T&Cs are 9.5px (~6.6pt on A4), and quote compact T&Cs stay at 11px", () => {
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/\.bd\.invoice-document \.fl-terms-compact p\{font-size:9\.5px;line-height:1\.22\}/);
    expect(css).toMatch(/\.fl-terms-compact p\{font-size:11px;line-height:1\.45\}/);
  });
});
