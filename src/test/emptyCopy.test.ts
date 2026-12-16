import { describe, expect, it } from "vitest";
import { jobsEmptyCopy, pipelineColEmpty, quotesEmptyCopy } from "@/lib/emptyCopy";

describe("empty copy", () => {
  it("jobs", () => {
    expect(jobsEmptyCopy("all", 0)).toMatchObject({ title: "Nothing booked", action: "add" });
    expect(jobsEmptyCopy("late", 3)).toMatchObject({ title: "Nothing running late", why: "All 3 jobs are on time.", action: "show-all" });
    expect(jobsEmptyCopy("on_site", 1).why).toBe("None of the 1 job in this view is on site right now.");
  });
  it("quotes", () => {
    const base = { search: "", archived: false, tab: "all", mine: false, total: 5 };
    expect(quotesEmptyCopy({ ...base, search: "zz" })).toMatchObject({ title: 'No quotes match "zz"', action: "clear-search" });
    expect(quotesEmptyCopy({ ...base, archived: true }).action).toBe("all");
    expect(quotesEmptyCopy({ ...base, total: 0, mine: true }).action).toBe("everyone");
    expect(quotesEmptyCopy({ ...base, total: 0 }).action).toBe("create");
    expect(quotesEmptyCopy({ ...base, tab: "expired" })).toMatchObject({ title: "Nothing in Expired", action: "all" });
  });
  it("pipeline columns", () => {
    expect(pipelineColEmpty("quote")).toContain("Drafts");
    expect(pipelineColEmpty("other")).toBe("Nothing in this stage.");
  });
});
