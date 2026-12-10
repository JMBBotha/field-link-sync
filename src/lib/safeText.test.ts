import { describe, expect, it } from "vitest";
import { csvCell, csvSafeText, escapeHtml } from "@/lib/safeText";

describe("text from clients cannot run as code or formulas", () => {
  it("escapes markup before it goes into a map popup", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(escapeHtml(null)).toBe("");
  });

  it("neutralises spreadsheet formulas but leaves normal text and numbers alone", () => {
    expect(csvSafeText("=HYPERLINK(\"http://x\")")).toBe("'=HYPERLINK(\"http://x\")");
    expect(csvSafeText("+27821234567")).toBe("+27821234567");
    expect(csvSafeText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvSafeText("-cmd|' /C calc'!A0")).toBe("'-cmd|' /C calc'!A0");
    expect(csvSafeText("-12.5")).toBe("-12.5");
    expect(csvSafeText("Johan Botha")).toBe("Johan Botha");
  });

  it("quotes every exported cell", () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell("=1+1")).toBe("\"'=1+1\"");
  });
});
