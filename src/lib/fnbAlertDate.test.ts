import { describe, expect, it } from "vitest";
import {
  fnbAlertTxnDate,
  resolveFnbAlertReceivedAt,
} from "../../supabase/functions/_shared/fnbAlertDate";

describe("FNB alert transaction date", () => {
  it("a 31 Dec alert received 1 Jan 2027 gives 2026-12-31", () => {
    expect(fnbAlertTxnDate(31, 12, "2027-01-01T08:00:00+02:00")).toBe("2026-12-31");
    expect(fnbAlertTxnDate(31, 12, "2027-01-02T08:00:00+02:00")).toBe("2026-12-31");
  });

  it("a normal same-year alert keeps the received year", () => {
    expect(fnbAlertTxnDate(3, 12, "2026-12-03T09:00:00+02:00")).toBe("2026-12-03");
    expect(fnbAlertTxnDate(12, 9, "2026-09-15T10:00:00+02:00")).toBe("2026-09-12");
  });

  it("the leap-day edge stays on a real 29 Feb on or before the received date", () => {
    expect(fnbAlertTxnDate(29, 2, "2028-03-01T08:00:00+02:00")).toBe("2028-02-29");
    expect(fnbAlertTxnDate(29, 2, "2028-02-29T08:00:00+02:00")).toBe("2028-02-29");
    expect(fnbAlertTxnDate(29, 2, "2027-03-01T08:00:00+02:00")).toBe("2024-02-29");
  });

  it("falls back to the current date with the same rollover when no received date is given", () => {
    const now = new Date("2027-01-02T08:00:00+02:00");
    expect(fnbAlertTxnDate(31, 12, null, now)).toBe("2026-12-31");
    expect(fnbAlertTxnDate(2, 1, null, now)).toBe("2027-01-02");
  });

  it("never returns a date after the received date", () => {
    expect(fnbAlertTxnDate(10, 12, "2026-12-05T08:00:00+02:00")).toBe("2025-12-10");
  });

  it("reads the Date header or Gmail internal timestamp when received_at is missing", () => {
    expect(resolveFnbAlertReceivedAt({
      headers: { Date: "Fri, 01 Jan 2027 08:00:00 +0200" },
    })).toBe("2027-01-01T06:00:00.000Z");
    expect(resolveFnbAlertReceivedAt({
      internalDate: "1798773600000",
    })).toBe(new Date(1798773600000).toISOString());
  });
});
