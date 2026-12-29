import { describe, expect, it } from "vitest";
import { fuzzyFilter, normalizeSearchText, scoreSearch, noResultsText } from "@/lib/fuzzySearch";
import { quoteDocSearchFields } from "@/components/quoting/QuotesList";
import { safeReturnTo, withReturnTo, clientTabPath } from "@/lib/returnTo";

// Real shape of Q-2026-0047 (read-only check 15 Dec 2026): client = company "Built Construction Solutions (Pty) Ltd",
// notes "Attention: Wayne Moore.", contact email wayne@builtconstruction.co.za.
const built = {
  ref: "Q-2026-0047", clientName: "Built Construction Solutions (Pty) Ltd", clientPhone: "+27 82 339 1503",
  raw: { customer_name: "Built Construction Solutions (Pty) Ltd", notes: "Attention: Wayne Moore.", reference_text: "Attn: Wayne Moore – Samsung Wind-Free cassettes + fresh air supply",
    customers: { name: "Built Construction Solutions (Pty) Ltd", company_name: "Built Construction Solutions (Pty) Ltd", email: "wayne@builtconstruction.co.za", phone: "+27 82 339 1503", address: "1 Everzicht Fairwinds Road, Eversdal Durbanville" } },
};
const others = [
  { ref: "Q-2026-0078", clientName: "Natasha Adriaan", clientPhone: "+27833050978", raw: { customers: { name: "Natasha Adriaan" } } },
  { ref: "Q-2026-0076", clientName: "John & Tylee Krynauw", raw: { customers: { name: "John & Tylee Krynauw" } } },
  { ref: "IND-0001688", clientName: "Wayne Haworth", raw: { customers: { name: "Wayne Haworth" } } },
];
const rows = [...others, built];
const refs = (q: string) => fuzzyFilter(rows, q, quoteDocSearchFields).map((r) => r.ref);

describe("fuzzy list search (Johan 15 Dec 2026)", () => {
  it("finds Q-2026-0047 by company, typo and contact", () => {
    for (const q of ["built", "biult", "build", "wane", "wayne", "BUILT", "Built Construction", "Bolt Construction", "builtconstruction"]) expect(refs(q), q).toContain("Q-2026-0047");
  });
  it("does not flood the list with junk", () => {
    expect(refs("xyzzy")).toEqual([]);
    expect(refs("natasha")).toEqual(["Q-2026-0078"]);
  });
  it("ranks exact / prefix matches above typo matches", () => {
    const list = [{ n: "Wayne Haworth" }, { n: "Waynefield" }, { n: "Dwayne Smith" }];
    const ranked = fuzzyFilter(list, "wayne", (r) => [r.n]).map((r) => r.n);
    expect(ranked.slice(0, 2)).toEqual(["Wayne Haworth", "Waynefield"]);
    expect(scoreSearch("wayne", ["Wayne Haworth"])).toBeGreaterThan(scoreSearch("wane", ["Wayne Haworth"]));
  });
  it("ignores case, punctuation and (Pty) Ltd", () => {
    expect(normalizeSearchText("Built Construction Solutions (Pty) Ltd.")).toBe("built construction solutions");
    expect(scoreSearch("krynau,", ["John & Tylee Krynauw"])).toBeGreaterThan(0);
  });
  it("matches phone numbers in 0 and +27 forms and quote numbers", () => {
    expect(refs("0823391503")).toContain("Q-2026-0047");
    expect(refs("0047")).toContain("Q-2026-0047");
  });
  it("empty-search text", () => {
    expect(noResultsText(" built ")).toBe('No results for "built"');
  });
});

describe("returnTo back navigation", () => {
  it("only allows in-app paths", () => {
    expect(safeReturnTo("/admin/customers/1?tab=quotes")).toBe("/admin/customers/1?tab=quotes");
    expect(safeReturnTo(encodeURIComponent("/admin/customers/1?tab=quotes"))).toBe("/admin/customers/1?tab=quotes");
    expect(safeReturnTo("https://evil.example")).toBeNull();
    expect(safeReturnTo("//evil.example")).toBeNull();
  });
  it("builds client tab URLs", () => {
    expect(clientTabPath("abc", "quotes")).toBe("/admin/customers/abc?tab=quotes");
    expect(withReturnTo("/admin/quote-builder?quoteId=q1", clientTabPath("abc", "quotes"))).toBe("/admin/quote-builder?quoteId=q1&returnTo=%2Fadmin%2Fcustomers%2Fabc%3Ftab%3Dquotes");
  });
});
