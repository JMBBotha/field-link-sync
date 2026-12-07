import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("useQuoteBuilderProducts cache and quote-page deferral", () => {
  const src = readFileSync("src/hooks/useQuoteBuilderProducts.ts", "utf8");

  it("keeps the live catalogue for 10 minutes and does not refetch on focus", () => {
    expect(src).toMatch(/staleTime:\s*10\s*\*\s*60_000/);
    expect(src).toMatch(/refetchOnWindowFocus:\s*false/);
  });

  it("waits for the open quote to load before fetching the catalogue", () => {
    expect(src).toContain("useOptionalQuoteContext");
    expect(src).toContain("serverReady");
    expect(src).toMatch(/enabled:\s*\(opts\?\.enabled \?\? true\) && quoteReady/);
  });
});
