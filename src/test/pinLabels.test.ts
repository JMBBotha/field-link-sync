import { describe, expect, it } from "vitest";
import { pinLabel, pinLabelsFrom } from "@/lib/pinLabels";

describe("pin labels", () => {
  it("labels a job by its title from rows already loaded, never by client name", () => {
    const cache = [[{ id: "j1", title: "Installation, 3 wall units", scheduled_for: "x", customers: { id: "c1", name: "Client 12" } }], { rows: [{ id: "c1", name: "Client 12" }] }];
    const l = pinLabelsFrom(cache, [{ kind: "job", id: "j1" }, { kind: "client", id: "c1" }, { kind: "job", id: "gone" }]);
    expect(l["job:j1"]).toBe("Installation, 3 wall units");
    expect(l["client:c1"]).toBe("Client 12");
    expect(l["job:gone"]).toBe("Pinned job");
  });
  it("falls back when the row is not on screen", () => {
    expect(pinLabel({ kind: "client", id: "x" })).toBe("Pinned client");
    expect(pinLabel({ kind: "client", id: "q" }, [{ id: "q", quote_number: "Q-1", name: "nope" }])).toBe("Pinned client");
  });
});
