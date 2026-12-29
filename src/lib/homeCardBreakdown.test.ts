import { describe, expect, it } from "vitest";
import { comingInBreakdown, figureBreakdown, kpiBreakdown, openLeadsBreakdown } from "./homeCardBreakdown";
import type { HomeKpi } from "./homeKpis";
import type { HomeMoneyFigure } from "./homeMoneyList";

describe("home card breakdowns", () => {
  it("summarises a KPI tile from the figure already on the card", () => {
    const kpi: HomeKpi = { key: "quotes", label: "Quotes open", value: "R 1 000", sub: "1 quote sent, not accepted", href: "/admin/quotes", solid: false };
    expect(kpiBreakdown(kpi)).toEqual({
      title: "Quotes open",
      lines: [
        { label: "Figure", value: "R 1 000" },
        { label: "Inside", value: "1 quote sent, not accepted" },
      ],
    });
  });

  it("lists the first money lines and says when more sit in the opened list", () => {
    const figure = {
      key: "cash",
      label: "Cash on hand",
      amount: 100,
      amountLabel: "R 100",
      explain: "Money in the bank.",
      info: "",
      href: "/admin/cash-health",
      action: "Open the list",
      testId: "money-cash",
      panel: { kind: "cash" as const },
      lines: Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, label: `Bank ${i + 1}`, amountLabel: "R 10", dateLabel: "As at 1 Dec", href: "/admin/cash-health" })),
    } as HomeMoneyFigure;
    const breakdown = figureBreakdown(figure);
    expect(breakdown.title).toBe("Cash on hand");
    expect(breakdown.lines[0]).toEqual({ label: "Total", value: "R 100" });
    expect(breakdown.lines.some((line) => line.label === "Bank 1")).toBe(true);
    expect(breakdown.lines.some((line) => line.label === "1 more in the list")).toBe(true);
  });

  it("counts open leads by stage", () => {
    const breakdown = openLeadsBreakdown([
      { id: "1", kind: "lead", customer: "A", stage: "New lead", typeLabel: null, amountLabel: null, href: "/", stale: false, place: null, detail: null } as never,
      { id: "2", kind: "quote", customer: "B", stage: "Quoting", typeLabel: null, amountLabel: "R 2", href: "/", stale: false, place: null, detail: null } as never,
    ]);
    expect(breakdown.lines).toEqual(expect.arrayContaining([
      { label: "Open", value: "2" },
      { label: "New lead", value: "1" },
      { label: "Quoting", value: "1" },
    ]));
  });

  it("splits coming-in rows into overdue, next 7 days and the rest of the 30", () => {
    const breakdown = comingInBreakdown({
      today: "2026-12-20",
      expected: {
        next30Label: "R 30",
        cash: 0,
        rows: [
          { id: "inv:a:final", label: "Late", amount: 10, amountLabel: "R 10", dateLabel: "", overdue: true, in7: false, in30: true },
          { id: "inv:b:final", label: "Soon", amount: 20, amountLabel: "R 20", dateLabel: "", overdue: false, in7: true, in30: true },
        ],
      },
    } as never);
    expect(breakdown.lines[0]).toEqual({ label: "Overdue now", value: "1 · R 10" });
    expect(breakdown.lines[1].label).toBe("Due next 7 days");
  });
});
