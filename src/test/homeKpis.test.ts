import { describe, expect, it } from "vitest";
import { deriveHomeKpis, homeDaySummary, homeDayTitle, jobsTodayFromStages, jobsTodaySub, waitAge } from "@/lib/homeKpis";
import { formatRandWhole } from "@/lib/rand";

describe("formatRandWhole", () => {
  it("formats whole rand with space groups", () => {
    expect(formatRandWhole(12500)).toBe("R 12 500");
    expect(formatRandWhole(186400.4)).toBe("R 186 400");
    expect(formatRandWhole(999.5)).toBe("R 1 000");
    expect(formatRandWhole(0)).toBe("R 0");
    expect(formatRandWhole(-1500)).toBe("-R 1 500");
    expect(formatRandWhole("2725.5")).toBe("R 2 726");
    expect(formatRandWhole(null)).toBe("R 0");
    expect(formatRandWhole(1250000)).toBe("R 1 250 000");
  });
});

describe("home KPIs", () => {
  it("waitAge reads minutes, hours and days", () => {
    expect(waitAge(4 * 60_000)).toBe("4 min");
    expect(waitAge(20_000)).toBe("1 min");
    expect(waitAge(3 * 3_600_000)).toBe("3 h");
    expect(waitAge(49 * 3_600_000)).toBe("2 days");
    expect(waitAge(0)).toBeNull();
    expect(waitAge(null)).toBeNull();
  });

  it("counts today's jobs from yard stages", () => {
    const j = jobsTodayFromStages([{ key: "waiting", count: 1 }, { key: "en_route", count: 1 }, { key: "on_site", count: 2 }, { key: "done", count: 0 }]);
    expect(j).toEqual({ total: 4, onSite: 2, booked: 2, done: 0 });
    expect(jobsTodaySub(j!)).toBe("2 on site, 2 booked");
    expect(jobsTodaySub({ total: 0, onSite: 0, booked: 0, done: 0 })).toBe("Nothing booked today");
    expect(jobsTodayFromStages(null)).toBeNull();
  });

  it("builds four tiles with only Ready to invoice solid", () => {
    const k = deriveHomeKpis({
      jobsToday: { total: 4, onSite: 2, booked: 2, done: 0 },
      newLeads: { count: 3, oldestMs: 4 * 60_000 },
      openQuotes: { count: 9, total: 186400 },
      readyToInvoice: { count: 2, total: 12500, actionHref: "/admin/invoices?state=draft" },
    });
    expect(k.map((t) => [t.key, t.value, t.sub])).toEqual([
      ["jobs", "4", "2 on site, 2 booked"],
      ["leads", "3", "Oldest waiting 4 min"],
      ["quotes", "R 186 400", "9 quotes sent, not accepted"],
      ["invoice", "R 12 500", "2 invoices to send"],
    ]);
    expect(k.filter((t) => t.solid).map((t) => t.key)).toEqual(["invoice"]);
  });

  it("leaves out a tile whose source is missing instead of showing zero", () => {
    const k = deriveHomeKpis({ jobsToday: null, newLeads: { count: 0, oldestMs: null }, readyToInvoice: { count: 1, total: 900 } });
    expect(k.map((t) => t.key)).toEqual(["leads", "invoice"]);
    expect(k[0].sub).toBe("All contacted");
    expect(k[1].sub).toBe("1 invoice to send");
  });
});

describe("home day title", () => {
  it("names the Johannesburg day", () => {
    expect(homeDayTitle(new Date("2026-12-16T08:00:00+02:00"))).toBe("Today, Wednesday 16 December");
    expect(homeDayTitle(new Date("2026-12-16T23:30:00Z"))).toBe("Today, Thursday 17 December");
  });
  it("summarises jobs and leads", () => {
    const k = deriveHomeKpis({ jobsToday: { total: 4, onSite: 2, booked: 2, done: 0 }, newLeads: { count: 1, oldestMs: 60_000 } });
    expect(homeDaySummary(k)).toBe("4 jobs booked, 1 new lead");
    expect(homeDaySummary([])).toBe("");
  });
});
