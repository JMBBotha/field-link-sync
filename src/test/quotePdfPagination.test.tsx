import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import BrandDocument from "@/components/documents/BrandDocument";

/**
 * Quote PDF page 1 (Johan 10 Dec 2026, Q-2026-0074): 4 lines on page 1, a third of the page blank, and the
 * 5th line + totals on page 2. Cause: the "keep together" group held the last line, the totals AND the
 * Overview / Payment / Banking cards, so the whole lot jumped to page 2 when it did not fit.
 * Now only the last line + totals stay together; each card is kept whole on its own.
 */
function renderQuote() {
  return render(
    <BrandDocument
      docType="quote" captureRoot="estimate" title="QUOTATION" number="Q-2026-0074"
      partyLabel="Prepared for" partyName="Walter Warner" partyLines={[]} meta={[]}
      sections={[{ key: "a", lines: [
        { key: "1", quantity: "1", name: "Unit", rate: 100, total: 100 },
        { key: "2", quantity: "1", name: "Electrical point", rate: 50, total: 50 },
      ] }]}
      totals={[{ label: "Subtotal excl VAT", value: 150 }, { label: "VAT 15%", value: 22.5 }]}
      grandLabel="Quote total incl VAT" grandTotal={172.5}
      cards={[{ title: "Overview", body: "Note." }, { title: "Payment", body: "70% deposit." }, { title: "Banking", body: "FNB." }]}
    />,
  ).container;
}

describe("quote PDF page-1 pagination", () => {
  it("keeps only the last line with the totals, never the Overview/Payment/Banking cards", () => {
    const c = renderQuote();
    const group = Array.from(c.querySelectorAll("[data-pdf-keep-group='quote-close']"));
    expect(group.map((el) => el.getAttribute("data-testid"))).toEqual(["doc-line", "estimate-totals"]);
    expect(c.querySelector("[data-testid='doc-closing']")?.hasAttribute("data-pdf-keep-group")).toBe(false);
    // the first line is not grouped, only the last one
    expect(c.querySelectorAll("[data-testid='doc-line']")[0].hasAttribute("data-pdf-keep-group")).toBe(false);
    // each card is still kept whole
    expect(c.querySelectorAll("[data-testid='doc-closing'] [data-pdf-keep]")).toHaveLength(3);
  });

  it("puts a spacer row between the last totals row and the blue total bar, and pads the bar", () => {
    const c = renderQuote();
    const rows = Array.from(c.querySelectorAll("[data-testid='estimate-totals'] tr"));
    expect(rows[rows.length - 1].className).toBe("g");
    expect(rows[rows.length - 2].className).toBe("tot-gap");
    const css = c.querySelector("style")?.textContent || "";
    expect(css).toMatch(/\.bd \.tot tr\.tot-gap td\{height:14px/);
    expect(css).toMatch(/\.bd \.tot \.g td\{[^}]*padding:11px 12px/);
  });
});
