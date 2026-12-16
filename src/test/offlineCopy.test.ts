import { describe, expect, it } from "vitest";
import { OFFLINE_RECONNECT, offlineMessage, queuedNote } from "@/lib/offlineCopy";

describe("offline copy", () => {
  it("uses the reconnect wording unless data is cached and changes queue", () => {
    expect(offlineMessage(false)).toBe(OFFLINE_RECONNECT);
    expect(offlineMessage(true)).toContain("Showing what was last loaded");
  });
  it("mentions queued changes only when there are some", () => {
    expect(queuedNote(0)).toBeNull();
    expect(queuedNote(1)).toBe("1 change saved on this device, sent when you're back online");
    expect(queuedNote(3)).toContain("3 changes");
  });
});
