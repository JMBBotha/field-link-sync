import { describe, expect, it } from "vitest";
import { shiftMonths, acceptedBetween, acceptedByMonth, conversionBetween, goalPace, lastMonthWindow, monthKeys, niceAxis, paymentsByMonth, pctChange, randCompact, sentBetween, smoothPath, sumPaymentsBetween } from "./frostedDashboard";

// 17 Dec 2026 14:00 SAST
const NOW = new Date("2026-12-17T12:00:00Z");

describe("frosted dashboard figures", () => {
  it("builds month keys ending this month", () => {
    expect(monthKeys(NOW, 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthKeys(new Date("2027-01-05T08:00:00Z"), 2)).toEqual(["2026-12", "2027-01"]);
  });

  it("compares with the same point last month, clamped to that month's length", () => {
    expect(lastMonthWindow(NOW)).toEqual({ from: "2026-11-01", to: "2026-11-17" });
    expect(lastMonthWindow(new Date("2027-03-31T08:00:00Z"))).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });

  it("counts settled payments only", () => {
    const pays = [
      { amount: 1000, payment_date: "2026-12-02", status: "paid" },
      { amount: 500, payment_date: "2026-12-03", status: "pending" },
      { amount: 250, payment_date: "2026-12-04", status: null, gateway: "manual" },
      { amount: 900, payment_date: "2026-11-10", status: "succeeded" },
    ];
    expect(sumPaymentsBetween(pays, "2026-12-01", "2026-12-17")).toBe(1250);
    expect(paymentsByMonth(pays, ["2026-11", "2026-12"])).toEqual([900, 1250]);
  });

  it("counts an option group once and averages sent quotes", () => {
    const qs = [
      { id: "a", status: "sent", total: 10000, sent_at: "2026-12-05T08:00:00Z", option_group_id: "g" },
      { id: "b", status: "sent", total: 12000, sent_at: "2026-12-05T08:00:00Z", option_group_id: "g" },
      { id: "c", status: "accepted", total: 20000, sent_at: "2026-12-06T08:00:00Z", accepted_at: "2026-12-10T08:00:00Z" },
    ];
    const s = sentBetween(qs, "2026-12-01", "2026-12-17");
    expect(s.count).toBe(2);
    expect(s.avg).toBe(15000);
    expect(acceptedBetween(qs, "2026-12-01", "2026-12-17")).toEqual({ count: 1, value: 20000 });
    expect(conversionBetween(qs, "2026-12-01", "2026-12-17")).toBe(50);
    expect(conversionBetween(qs, "2026-01-01", "2026-01-31")).toBeNull();
    expect(acceptedByMonth(qs, ["2026-11", "2026-12"])).toEqual([0, 20000]);
  });

  it("hides a trend when there is nothing to compare with", () => {
    expect(pctChange(120, 100)).toBe(20);
    expect(pctChange(120, 0)).toBeNull();
    expect(pctChange(null, 100)).toBeNull();
  });

  it("works out the monthly goal pace", () => {
    const g = goalPace(306000, 450000, NOW);
    expect(g.pct).toBe(68);
    expect(g.stillToGo).toBe(144000);
    expect(g.daysLeft).toBe(15);
    expect(g.neededPerDay).toBe(9600);
    expect(g.projected).toBeCloseTo((306000 / 17) * 31, 1);
    expect(g.onPace).toBe(true);
    const none = goalPace(1000, null, NOW);
    expect(none.pct).toBeNull();
    expect(none.onPace).toBeNull();
  });

  it("formats short rand labels", () => {
    expect(randCompact(450000)).toBe("R 450K");
    expect(randCompact(2614000)).toBe("R 2.61M");
    expect(randCompact(12500)).toBe("R 12.5K");
    expect(randCompact(950)).toBe("R 950");
  });

  it("shifts a day back whole months", () => {
    expect(shiftMonths("2026-12-17", -6)).toBe("2026-06-17");
    expect(shiftMonths("2027-03-31", -1)).toBe("2027-02-28");
  });

  it("makes a round axis and a smooth path", () => {
    expect(niceAxis(380000)).toEqual([0, 200000, 400000]);
    expect(niceAxis(0)).toEqual([0]);
    expect(niceAxis(100000, 450000)).toEqual([0, 250000, 500000]);
    expect(smoothPath([{ x: 0, y: 10 }, { x: 10, y: 5 }], 20)).toMatch(/^M0,10 C/);
  });
});
