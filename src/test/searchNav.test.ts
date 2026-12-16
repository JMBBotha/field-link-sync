import { describe, expect, it } from "vitest";
import { GO_TO, goToMatches, moveIndex } from "@/lib/searchNav";

describe("search nav", () => {
  it("moves and wraps", () => {
    expect(moveIndex(-1, 1, 3)).toBe(0);
    expect(moveIndex(-1, -1, 3)).toBe(2);
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(0, 1, 0)).toBe(-1);
  });
  it("matches go-to shortcuts", () => {
    expect(goToMatches("")).toHaveLength(GO_TO.length);
    expect(goToMatches("inv").map((g) => g.id)).toEqual(["invoices"]);
    expect(goToMatches("pipe").map((g) => g.id)).toEqual(["jobs-pipeline"]);
    expect(goToMatches("client 12")).toEqual([]);
  });
});
