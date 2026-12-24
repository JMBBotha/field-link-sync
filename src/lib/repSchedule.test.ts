import { describe, expect, it } from "vitest";
import {
  blockStyle, daySummary, exportScheduleCsv, filterRepsForViewer, filterVisitsForViewer,
  fiveDayStrip, monthGrid, toVisit, visitKindOf, weekDates, type ScheduleRep, type ScheduleVisit,
} from "./repSchedule";

const visit = (p: Partial<ScheduleVisit> & { key: string }): ScheduleVisit => ({
  scheduleId: p.key, leadId: "l", jobId: null, agentId: "thabo", date: "2026-12-24",
  start: "09:00", end: "11:00", status: "accepted", customerName: "R. Botha",
  address: "12 Main, Somerset West", suburb: "Somerset West", notes: null,
  kind: "site", title: "Site Visit — R. Botha", ...p,
});

describe("rep schedule helpers", () => {
  it("classifies site visits, installs and service", () => {
    expect(visitKindOf({ serviceType: "Site visit" })).toBe("site");
    expect(visitKindOf({ jobId: "j1", jobType: "installation" })).toBe("install");
    expect(visitKindOf({ serviceType: "Annual service" })).toBe("service");
  });

  it("builds a Monday-start week and a 5-day strip", () => {
    expect(weekDates("2026-12-24")).toEqual([
      "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27",
    ]);
    expect(fiveDayStrip("2026-12-24")).toEqual([
      "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25",
    ]);
  });

  it("pads the mini month from Monday", () => {
    const cells = monthGrid(2026, 11);
    expect(cells).toHaveLength(42);
    expect(cells[0].iso).toBe("2026-11-30");
    expect(cells.find((c) => c.iso === "2026-12-24")?.inMonth).toBe(true);
  });

  it("keeps sales reps on their own visits and lets admin filter", () => {
    const rows = [
      visit({ key: "1", agentId: "thabo" }),
      visit({ key: "2", agentId: "pieter", customerName: "A. van Wyk" }),
    ];
    expect(filterVisitsForViewer(rows, { role: "sales", userId: "thabo" }).map((v) => v.key)).toEqual(["1"]);
    expect(filterVisitsForViewer(rows, { role: "admin", userId: "johan", selectedRepId: "pieter" }).map((v) => v.key)).toEqual(["2"]);
    expect(filterVisitsForViewer(rows, { role: "admin", userId: "johan" })).toHaveLength(2);
    expect(filterVisitsForViewer(rows, { role: "tech", userId: "kyle" })).toEqual([]);
  });

  it("hides other reps from a salesperson's Field Reps list", () => {
    const reps: ScheduleRep[] = [
      { id: "thabo", name: "Thabo Mokoena", lane: "sales", title: "Site Visit Rep" },
      { id: "pieter", name: "Pieter van der Merwe", lane: "sales", title: "Site Visit Rep" },
    ];
    expect(filterRepsForViewer(reps, { role: "sales", userId: "thabo" }).map((r) => r.id)).toEqual(["thabo"]);
    expect(filterRepsForViewer(reps, { role: "admin", userId: "johan" })).toHaveLength(2);
    expect(filterRepsForViewer(reps, { role: "tech", userId: "kyle" })).toEqual([]);
  });

  it("places a 09:00–11:00 block on the 08:00 grid", () => {
    expect(blockStyle("09:00", "11:00", 8, 72)).toEqual({ top: 72, height: 140 });
  });

  it("summarises a day and exports csv", () => {
    const rows = [
      visit({ key: "1", status: "completed" }),
      visit({ key: "2", status: "in_progress" }),
      visit({ key: "3", status: "accepted" }),
    ];
    expect(daySummary(rows)).toEqual({ done: 1, inProgress: 1, upcoming: 1, total: 3 });
    const csv = exportScheduleCsv(rows, [{ id: "thabo", name: "Thabo Mokoena", lane: "sales", title: "Rep" }]);
    expect(csv.split("\n")[0]).toContain("Date,Start,End");
    expect(csv).toContain("Thabo Mokoena");
  });

  it("fills suburb and default end time", () => {
    const v = toVisit({
      key: "lead:1", date: "2026-12-24", start: "09:00:00", customerName: "R. Botha",
      address: "12 Main, Somerset West, Cape Town", serviceType: "Site visit",
    });
    expect(v.suburb).toBe("Somerset West");
    expect(v.end).toBe("10:00");
    expect(v.kind).toBe("site");
  });
});
