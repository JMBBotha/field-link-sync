import { beforeEach, describe, expect, it } from "vitest";
import {
  greetingForOpen,
  isEveningClose,
  isSignOffUtterance,
  johannesburgDate,
  loadGreetingState,
  pickOpenGreeting,
  shouldGreetOnOpen,
  signOffLine,
} from "@/lib/mandy/openGreeting";

describe("Mandy open greeting", () => {
  beforeEach(() => localStorage.clear());

  it("uses the Johannesburg calendar date", () => {
    expect(johannesburgDate(new Date("2026-12-29T22:30:00Z"))).toBe("2026-12-30");
  });

  it("gives a full greeting on the first open of the day, with a hook", () => {
    const first = greetingForOpen({
      userId: "u1",
      name: "Johan",
      now: new Date("2026-12-29T06:10:00Z"),
      hook: { kind: "carry", topic: "the House 18 invoice" },
      rand: () => 0,
    });
    expect(first.text).toMatch(/morning, Johan/i);
    expect(first.text).toMatch(/House 18 invoice/);
    expect(loadGreetingState("u1").lastFullDate).toBe("2026-12-29");
  });

  it("later the same day is only a short hello, unless a design is back", () => {
    greetingForOpen({ userId: "u1", name: "Johan", now: new Date("2026-12-29T06:10:00Z"), rand: () => 0 });
    const later = greetingForOpen({
      userId: "u1",
      name: "Johan",
      now: new Date("2026-12-29T08:10:00Z"),
      hook: { kind: "carry", topic: "the House 18 invoice" },
      rand: () => 0,
    });
    expect(later.text).toMatch(/^(Hi|Hey) Johan$/);
    expect(later.text).not.toMatch(/House 18/);

    const design = greetingForOpen({
      userId: "u1",
      name: "Johan",
      now: new Date("2026-12-29T10:10:00Z"),
      hook: { kind: "design", revision: "Rev A", id: "job-1" },
      rand: () => 0,
    });
    expect(design.text).toMatch(/designer sent Rev A back/);
  });

  it("does not greet again within a minute", () => {
    greetingForOpen({ userId: "u1", name: "Johan", now: new Date("2026-12-29T06:10:00Z"), rand: () => 0 });
    expect(shouldGreetOnOpen("u1", Date.parse("2026-12-29T06:10:30Z"))).toBe(false);
    const again = greetingForOpen({ userId: "u1", name: "Johan", now: new Date("2026-12-29T06:10:30Z"), rand: () => 0 });
    expect(again.text).toBeNull();
  });

  it("recognises a goodbye and an evening close", () => {
    expect(isSignOffUtterance("that's it for today")).toBe(true);
    expect(isSignOffUtterance("bye")).toBe(true);
    expect(isSignOffUtterance("night")).toBe(true);
    expect(isSignOffUtterance("open the last quote")).toBe(false);
    expect(signOffLine("Johan")).toBe("See you tomorrow, Johan.");
    expect(isEveningClose(new Date("2026-12-29T15:30:00Z"))).toBe(true); // 17:30 SAST
    expect(isEveningClose(new Date("2026-12-29T12:00:00Z"))).toBe(false); // 14:00 SAST
  });

  it("does not repeat the last few full greetings", () => {
    const a = pickOpenGreeting({ name: "Johan", part: "morning", firstOfDay: true, recent: [], rand: () => 0 });
    const b = pickOpenGreeting({ name: "Johan", part: "morning", firstOfDay: true, recent: [a], rand: () => 0 });
    expect(b).not.toBe(a);
  });
});
