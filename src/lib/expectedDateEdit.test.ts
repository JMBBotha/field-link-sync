import { describe, expect, it } from "vitest";
import { remainingIsRetention, shownRetentionDate } from "./expectedDateEdit";

describe("retention expected date", () => {
  it("House 88 remaining holdback is retention, and the deposit date is not the retention date", () => {
    expect(remainingIsRetention(72605.46, 76426.79, 3821.33)).toBe(true);
    expect(remainingIsRetention(38213.4, 76426.79, 38213.39)).toBe(false);
    expect(shownRetentionDate({
      expected_retention_date: "2027-01-15",
      expected_final_date: null,
      due_date: "2026-12-01",
      due_date_source: "manual",
    })).toBe("2027-01-15");
    expect(shownRetentionDate({
      expected_retention_date: null,
      expected_final_date: null,
      due_date: "2026-12-01",
      due_date_source: "manual",
    })).toBe("2026-12-01");
  });
});
