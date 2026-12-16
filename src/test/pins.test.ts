import { describe, expect, it } from "vitest";
import { MAX_PINS, PINS_KEY, isPinned, pinHref, readPins, togglePin, writePins } from "@/lib/pins";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe("pins", () => {
  it("toggles newest first and caps the list", () => {
    let p = togglePin([], "job", "j1");
    p = togglePin(p, "client", "c1");
    expect(p).toEqual([{ kind: "client", id: "c1" }, { kind: "job", id: "j1" }]);
    expect(isPinned(p, "job", "j1")).toBe(true);
    p = togglePin(p, "job", "j1");
    expect(isPinned(p, "job", "j1")).toBe(false);
    for (let i = 0; i < 12; i++) p = togglePin(p, "job", "x" + i);
    expect(p).toHaveLength(MAX_PINS);
    expect(p[0].id).toBe("x11");
  });

  it("stores only kind and id, never details", () => {
    const s = mem();
    writePins([{ kind: "client", id: "c1", name: "Client 9", phone: "021" } as never], s);
    expect(JSON.parse(s.getItem(PINS_KEY)!)).toEqual([{ kind: "client", id: "c1" }]);
    expect(readPins(s)).toEqual([{ kind: "client", id: "c1" }]);
  });

  it("ignores bad or tampered storage", () => {
    const s = mem();
    s.setItem(PINS_KEY, "not json");
    expect(readPins(s)).toEqual([]);
    s.setItem(PINS_KEY, JSON.stringify([{ kind: "job", id: "<script>" }, { kind: "x", id: "a" }, { kind: "job", id: "ok-1" }, { kind: "job", id: "ok-1" }]));
    expect(readPins(s)).toEqual([{ kind: "job", id: "ok-1" }]);
    expect(togglePin([], "job", "bad id!")).toEqual([]);
  });

  it("links to the job or client page", () => {
    expect(pinHref({ kind: "job", id: "j1" })).toBe("/admin/jobs/j1");
    expect(pinHref({ kind: "client", id: "c1" })).toBe("/admin/customers/c1");
  });
});
