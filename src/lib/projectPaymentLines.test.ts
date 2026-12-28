import { describe, expect, it } from "vitest";
import { buildPaymentLines, correctRetentionExpectedYear, johannesburgToday, splitPayments } from "@/lib/projectPaymentLines";

const house21Payments = [
  { amount: 38213.4, payment_date: "2026-11-01", status: "paid" },
  { amount: 34840.32, payment_date: "2026-12-02", status: "paid" },
];

describe("retention expected year", () => {
  it("shows House 21 retention as 1 Feb 2027 when the stored date is 1 Feb 2026, before the invoice", () => {
    expect(correctRetentionExpectedYear("2026-02-01", "2026-10-12")).toBe("2027-02-01");
  });
  it("leaves a retention date that is already after the invoice", () => {
    expect(correctRetentionExpectedYear("2027-02-01", "2026-10-12")).toBe("2027-02-01");
    expect(correctRetentionExpectedYear("2026-12-01", "2026-10-12")).toBe("2026-12-01");
  });
});

describe("payment line colours", () => {
  it("marks paid deposit and later payment green, and upcoming retention orange", () => {
    const lines = buildPaymentLines({
      depositAmount: 38213.4,
      depositPaid: 38213.4,
      depositPaidAt: "2026-11-01",
      paidTotal: 73053.72,
      balance: 3373.07,
      total: 76426.79,
      status: "partially_paid",
      depositExpected: "2026-11-01",
      retentionExpected: "2027-02-01",
      retentionOpen: true,
      payments: house21Payments,
      today: "2026-12-28",
    });
    expect(lines.map((l) => [l.kind, l.tone, l.amount, l.date])).toEqual([
      ["deposit", "green", 38213.4, "2026-11-01"],
      ["later", "green", 34840.32, "2026-12-02"],
      ["retention", "orange", 3373.07, "2027-02-01"],
    ]);
    expect(lines.some((l) => l.editPart === "deposit")).toBe(false);
  });

  it("marks an expected date before today in South Africa as red", () => {
    const lines = buildPaymentLines({
      depositAmount: 10000,
      depositPaid: 0,
      paidTotal: 0,
      balance: 20000,
      total: 20000,
      status: "sent",
      depositExpected: "2026-12-01",
      finalExpected: "2027-02-01",
      retentionOpen: false,
      today: "2026-12-28",
    });
    const deposit = lines.find((l) => l.kind === "deposit");
    expect(deposit?.tone).toBe("red");
    expect(deposit?.date).toBe("2026-12-01");
    expect(deposit?.editPart).toBe("deposit");
    const fin = lines.find((l) => l.kind === "final");
    expect(fin?.tone).toBe("orange");
  });

  it("uses the Johannesburg calendar day, not UTC, around midnight", () => {
    // 28 Dec 2026 00:30 SAST is still 27 Dec 2026 in UTC.
    const sastMorning = new Date("2026-12-27T22:30:00Z");
    expect(johannesburgToday(sastMorning)).toBe("2026-12-28");
    const lines = buildPaymentLines({
      depositAmount: 5000,
      depositPaid: 0,
      paidTotal: 0,
      balance: 5000,
      total: 5000,
      status: "sent",
      depositExpected: "2026-12-27",
      retentionOpen: false,
      today: johannesburgToday(sastMorning),
    });
    expect(lines.find((l) => l.kind === "deposit")?.tone).toBe("red");
  });

  it("keeps an unpaid deposit's expected date, and hides it once the deposit is paid", () => {
    const unpaid = buildPaymentLines({
      depositAmount: 38213.4,
      depositPaid: 0,
      paidTotal: 0,
      balance: 76426.79,
      total: 76426.79,
      status: "sent",
      depositExpected: "2026-11-01",
      finalExpected: "2027-01-15",
      retentionOpen: false,
      today: "2026-10-20",
    });
    expect(unpaid.find((l) => l.kind === "deposit")?.editPart).toBe("deposit");
    expect(unpaid.find((l) => l.kind === "deposit")?.date).toBe("2026-11-01");

    const paid = buildPaymentLines({
      depositAmount: 38213.4,
      depositPaid: 38213.4,
      depositPaidAt: "2026-11-01",
      paidTotal: 38213.4,
      balance: 38213.39,
      total: 76426.79,
      status: "partially_paid",
      depositExpected: "2026-11-01",
      finalExpected: "2027-02-01",
      retentionOpen: false,
      payments: [{ amount: 38213.4, payment_date: "2026-11-01", status: "paid" }],
      today: "2026-12-28",
    });
    expect(paid.some((l) => l.editPart === "deposit")).toBe(false);
    expect(paid.find((l) => l.kind === "deposit")?.tone).toBe("green");
  });

  it("shows each later payment with its own paid date", () => {
    const split = splitPayments(house21Payments, 38213.4);
    expect(split.depositDate).toBe("2026-11-01");
    expect(split.later).toEqual([{ amount: 34840.32, date: "2026-12-02" }]);
  });
});
