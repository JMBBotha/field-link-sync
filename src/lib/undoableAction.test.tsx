import { describe, expect, it, vi, beforeEach } from "vitest";

const calls: any[] = [];
const success = vi.fn();
const error = vi.fn();
vi.mock("@/components/ui/sonner", () => ({
  toast: Object.assign((msg: string, opts: any) => { calls.push({ msg, opts }); return 1; }, { success: (...a: any[]) => success(...a), error: (...a: any[]) => error(...a) }),
}));

import { showUndo, UNDO_MS } from "./undoableAction";

describe("showUndo", () => {
  beforeEach(() => { calls.length = 0; success.mockClear(); error.mockClear(); });

  it("shows one Undo toast for 5 seconds", () => {
    showUndo("Client archived", () => {});
    expect(UNDO_MS).toBe(5000);
    expect(calls[0].msg).toBe("Client archived");
    expect(calls[0].opts.duration).toBe(5000);
    expect(calls[0].opts.action.label).toBe("Undo");
    expect(calls[0].opts.className).toBe("fl-undo-toast");
  });

  it("runs the revert and confirms when Undo is pressed", async () => {
    const undo = vi.fn(async () => {});
    showUndo("3 products archived", undo, { undoneMessage: "Products restored" });
    calls[0].opts.action.onClick();
    await vi.waitFor(() => expect(success).toHaveBeenCalledWith("Products restored"));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("tells the user when the revert fails", async () => {
    showUndo("x", async () => { throw new Error("nope"); });
    calls[0].opts.action.onClick();
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith("Could not undo", { description: "nope" }));
  });
});
