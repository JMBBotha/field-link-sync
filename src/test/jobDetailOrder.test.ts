import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// 16 Dec 2026: job pages crashed with "Cannot access 'job' before initialization" because the
// cancel-info query (PR #306) read `job` before the job query declared it. CI's "tsc --noEmit"
// does not check the app files (root tsconfig has "files": []), so this test guards the order.
describe("Job detail page: no variable read before it is declared", () => {
  const src = readFileSync("src/pages/admin/AdminJobDetailPage.tsx", "utf8");
  it("declares the job query before the cancel-info query that reads job", () => {
    const decl = src.indexOf("const { data: job, isLoading } = useQuery(");
    const use = src.indexOf('queryKey: ["job-cancel-info"');
    expect(decl).toBeGreaterThan(-1);
    expect(use).toBeGreaterThan(-1);
    expect(decl).toBeLessThan(use);
  });
});
