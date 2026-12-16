import { describe, expect, it } from "vitest";
import { dropIso, groupWeek, jhbDayOf, unbookedJobs } from "@/lib/weekAgenda";

const j = (id: string, when: string | null, status = "scheduled") => ({ id, title: id, status, scheduled_for: when });

describe("week agenda", () => {
  it("groups by Johannesburg day in time order", () => {
    const days = ["2026-12-14", "2026-12-15", "2026-12-16"];
    const g = groupWeek([j("b", "2026-12-16T13:30:00+02:00"), j("a", "2026-12-16T08:00:00+02:00"), j("late", "2026-12-15T23:30:00+02:00"), j("x", "2026-12-20T08:00:00+02:00"), j("c", "2026-12-14T09:00:00+02:00", "cancelled")], days);
    expect(g["2026-12-16"].map((x) => x.id)).toEqual(["a", "b"]);
    expect(g["2026-12-15"].map((x) => x.id)).toEqual(["late"]);
    expect(g["2026-12-14"]).toEqual([]);
  });
  it("uses Johannesburg time for the day", () => {
    expect(jhbDayOf("2026-12-15T22:30:00Z")).toBe("2026-12-16");
  });
  it("lists unbooked open jobs only", () => {
    expect(unbookedJobs([j("a", null), j("b", "2026-12-16T08:00:00+02:00"), j("c", null, "completed")]).map((x) => x.id)).toEqual(["a"]);
  });
  it("keeps the time when moving, 08:00 when booking", () => {
    expect(dropIso("2026-12-18", "2026-12-16T13:30:00+02:00")).toBe("2026-12-18T11:30:00.000Z");
    expect(dropIso("2026-12-18", null)).toBe("2026-12-18T06:00:00.000Z");
  });
});
