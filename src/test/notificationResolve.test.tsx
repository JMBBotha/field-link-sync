import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const navigate = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    from: () => ({ select: () => ({ in: () => ({ gte: () => ({ limit: async () => ({ data: [], error: null }) }) }), eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    channel: () => ({ on: function () { return this; }, subscribe: function () { return this; } }),
    removeChannel: vi.fn(),
  },
}));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<any>()), useNavigate: () => navigate }));
vi.mock("sonner", () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn(), dismiss: vi.fn() });
  return { toast, Toaster: () => null };
});
vi.mock("@/components/calls/CallRecordingPlayer", () => ({ default: () => null }));

import NotificationsList from "@/components/notifications/NotificationsList";
import { applyPatch, cleanNote, reopenPatch, resolutionLabel, resolvePatch, splitOpenHandled } from "@/components/notifications/notificationResolve";

const bell = (id: string, extra: any = {}) => ({
  id, type: "sales_nudge", title: "Quote follow-up call", body: "Johan Peyper: follow-up call", read: false,
  related_id: "q-" + id, created_at: new Date(Date.now() - 60_000).toISOString(), metadata: { entity: "quote", stage: "followup" }, ...extra,
});
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => navigate.mockReset());

describe("notificationResolve helpers", () => {
  it("resolvePatch marks read, trims the note, keeps who and when", () => {
    const p = resolvePatch("handled", "  called him back  ", "u1", new Date("2026-12-14T05:00:00Z"));
    expect(p).toEqual({ resolved_at: "2026-12-14T05:00:00.000Z", resolved_by: "u1", resolution: "handled", resolution_note: "called him back", read: true });
    expect(resolvePatch("dismissed", "   ", "u1").resolution_note).toBeNull();
    expect(cleanNote("x".repeat(900))!.length).toBe(500);
  });
  it("reopen clears the close fields only", () => {
    expect(reopenPatch()).toEqual({ resolved_at: null, resolved_by: null, resolution: null, resolution_note: null });
  });
  it("auto note drops the repeated prefix", async () => {
    const { resolutionNoteText } = await import("@/components/notifications/notificationResolve");
    expect(resolutionNoteText({ resolution_note: "Auto-closed: client invoice paid" })).toBe("Client invoice paid");
    expect(resolutionNoteText({ resolution_note: "booked Tue" })).toBe("Booked Tue");
  });
  it("labels", () => {
    expect(resolutionLabel({ resolution: "handled" })).toBe("Handled");
    expect(resolutionLabel({ resolution: "dismissed" })).toBe("Not needed");
    expect(resolutionLabel({ resolution: "auto" })).toBe("Auto-closed");
  });
  it("splits open and handled, nothing dropped", () => {
    const list = [bell("a"), bell("b", { resolved_at: "2026-12-14T05:00:00Z", resolution: "auto" }), bell("c")];
    const { open, handled } = splitOpenHandled(list);
    expect(open.map((n) => n.id).sort()).toEqual(["a", "c"]);
    expect(handled.map((n) => n.id)).toEqual(["b"]);
    const patched = applyPatch(list, ["a"], resolvePatch("handled", null, "u1"));
    expect(splitOpenHandled(patched).open.map((n) => n.id)).toEqual(["c"]);
    expect(patched).toHaveLength(3);
  });
});

describe("bell mark buttons (Johan 14 Dec)", () => {
  it("Handled with an optional note", () => {
    const onResolve = vi.fn();
    wrap(<NotificationsList notifications={[bell("a")] as any} onResolve={onResolve} onReopen={vi.fn()}
      onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("notif-mark-handled"));
    fireEvent.change(screen.getByTestId("notif-note"), { target: { value: "He paid, job booked" } });
    fireEvent.click(screen.getByTestId("notif-note-save"));
    expect(onResolve).toHaveBeenCalledWith(["a"], "handled", "He paid, job booked");
  });

  it("Not needed without a note", () => {
    const onResolve = vi.fn();
    wrap(<NotificationsList notifications={[bell("a")] as any} onResolve={onResolve}
      onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("notif-mark-dismissed"));
    fireEvent.click(screen.getByTestId("notif-note-save"));
    expect(onResolve).toHaveBeenCalledWith(["a"], "dismissed", "");
  });

  it("Mark all handled asks first, then marks every open one in view", () => {
    const onResolve = vi.fn();
    wrap(<NotificationsList notifications={[bell("a"), bell("b", { body: "Someone else: follow-up call" })] as any} onResolve={onResolve}
      onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("notif-mark-all-handled"));
    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.getByTestId("notif-confirm-all").textContent).toContain("Mark 2 notifications as handled?");
    fireEvent.change(screen.getByTestId("notif-all-note"), { target: { value: "cleanup" } });
    fireEvent.click(screen.getByTestId("notif-confirm-all-yes"));
    expect(onResolve).toHaveBeenCalledWith(["a", "b"], "handled", "cleanup");
  });

  it("Handled tab shows the note and Reopen", () => {
    const onReopen = vi.fn();
    const done = bell("z", { read: true, resolved_at: new Date().toISOString(), resolution: "auto", resolution_note: "Auto-closed: invoice paid" });
    wrap(<NotificationsList notifications={[]} handled={[done] as any} onResolve={vi.fn()} onReopen={onReopen}
      onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("All clear — nothing open")).toBeTruthy();
    fireEvent.click(screen.getByText((_, el) => el?.tagName === "BUTTON" && !!el.textContent?.startsWith("Handled")));
    expect(screen.getByTestId("notif-closed-note").textContent).toBe("Invoice paid");
    expect(screen.getByText("Auto-closed")).toBeTruthy();
    fireEvent.click(screen.getByTestId("notif-reopen"));
    expect(onReopen).toHaveBeenCalledWith("z");
    expect(screen.queryByTestId("notif-mark-handled")).toBeNull();
  });

  it("without onResolve the old Mark all read stays (harnesses)", () => {
    wrap(<NotificationsList notifications={[bell("a", { type: "special_ending" })] as any}
      onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByTestId("notif-mark-handled")).toBeNull();
    expect(screen.getByText("Mark all read")).toBeTruthy();
  });
});
