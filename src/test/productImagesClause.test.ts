import { describe, expect, it } from "vitest";
import { buildTermsBlocks, standardTermsPlain } from "@/lib/defaultTerms";
import { ORIGINAL_TERMS_TEXT, PRODUCT_IMAGES_CLAUSE, PRODUCT_IMAGES_CLAUSE_TEXT, originalTermsSections, withProductImagesClause } from "@/lib/originalTerms";

describe("product images terms line (Johan 6 Dec 2026)", () => {
  it("is exactly this line", () => {
    expect(PRODUCT_IMAGES_CLAUSE_TEXT).toBe("Product images are for illustration only and may differ slightly from the unit supplied; we use the most recent manufacturer or supplier image available.");
  });
  it("is clause 1.3 under Scope of Work on Massair CT quotes and invoices, and nothing else changes", () => {
    const sections = originalTermsSections();
    expect(sections[0].heading).toBe("Scope of Work");
    expect(sections[0].lines).toHaveLength(3);
    expect(sections[0].lines[2]).toBe(PRODUCT_IMAGES_CLAUSE);
    // every other section is word for word the stored text
    const stored = ORIGINAL_TERMS_TEXT.split("\n").map((l) => l.trim()).filter(Boolean);
    const shown = sections.flatMap((s) => [...(s.kicker ? [s.kicker] : []), s.heading + (/importance|for commercial/i.test(s.heading) ? "" : ":"), ...s.lines]);
    expect(shown.filter((l) => l !== PRODUCT_IMAGES_CLAUSE).map((l) => l.replace(/[:,]$/, ""))).toEqual(stored.map((l) => l.replace(/[:,]$/, "")));
    expect(withProductImagesClause(ORIGINAL_TERMS_TEXT).replace(`\n${PRODUCT_IMAGES_CLAUSE}`, "")).toBe(ORIGINAL_TERMS_TEXT);
  });
  it("is added once, and left out of text that has no Scope of Work clause 1.2", () => {
    const once = withProductImagesClause(ORIGINAL_TERMS_TEXT);
    expect(withProductImagesClause(once)).toBe(once);
    expect(withProductImagesClause("Some other text")).toBe("Some other text");
  });
  it("is clause 1.3 in the standard terms of other companies too", () => {
    const blocks = buildTermsBlocks({ companyName: "Test Co" }).filter((b) => b.type === "paragraph").map((b) => b.text);
    expect(blocks.indexOf(PRODUCT_IMAGES_CLAUSE)).toBe(blocks.findIndex((t) => t.startsWith("1.2 ")) + 1);
    expect(standardTermsPlain({ companyName: "Test Co" })).toContain(PRODUCT_IMAGES_CLAUSE_TEXT);
  });
});
