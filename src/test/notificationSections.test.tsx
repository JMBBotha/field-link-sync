import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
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
import { SECTIONS, groupIntoSections, sectionOf } from "@/components/notifications/notificationSections";

let seq = 0;
const bell = (type: string, title: string, extra: any = {}) => ({
  id: "n" + ++seq, type, title, body: "Demo " + seq, read: false, related_id: "r" + seq,
  created_at: new Date(Date.now() - seq * 60_000).toISOString(), metadata: {}, ...extra,
});
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => navigate.mockReset());

describe("bell sections mapping (Johan 14 Dec)", () => {
  const cases: [string, any, string][] = [
    ["bot_proposal", {}, "walda"],
    ["new_lead", {}, "leads"], ["lead_assigned", {}, "leads"], ["lead_sla_contact", {}, "leads"], ["no_agents_available", {}, "leads"],
    ["call_logged", {}, "leads"], ["call_admin_followup", {}, "leads"], ["request_alert", {}, "leads"], ["request_offer", {}, "leads"],
    ["appointment_reschedule_request", {}, "leads"], ["whatsapp_customer_message", {}, "leads"],
    ["sales_nudge", { entity: "lead" }, "leads"],
    ["sales_nudge", { entity: "quote" }, "quotes"],
    ["quote_status_change", {}, "quotes"], ["quote_email_failed", {}, "quotes"], ["quote_accepted_send_invoice", {}, "quotes"], ["quote_accepted_handover", {}, "quotes"],
    ["sales_nudge", { entity: "invoice" }, "invoices"],
    ["invoice_paid", {}, "invoices"], ["invoice_ready_to_send", {}, "invoices"], ["invoice_final_sent", {}, "invoices"],
    ["invoice_send_blocked", {}, "invoices"], ["deposit_paid", {}, "invoices"],
    ["job_schedule", {}, "jobs"], ["job_status_change", {}, "jobs"], ["job_watchdog", {}, "jobs"], ["entity_update", {}, "jobs"],
    ["assignment_created", {}, "jobs"], ["install_offer_unclaimed", {}, "jobs"],
    ["unit_content_draft", {}, "catalogue"], ["special_ending", {}, "catalogue"],
    ["network_applicant", {}, "other"], ["tool_lost", {}, "other"], ["something_new", {}, "other"], ["", {}, "other"],
  ];
  it.each(cases)("%s %j -> %s", (type, metadata, expected) => {
    expect(sectionOf({ type, metadata })).toBe(expected);
  });

  it("orders sections by priority and hides empty ones", () => {
    const list = [bell("job_schedule", "Job Scheduled"), bell("invoice_paid", "Invoice Paid"), bell("bot_proposal", "WALDA needs your OK"), bell("new_lead", "New Lead")];
    expect(groupIntoSections(list).map((s) => s.key)).toEqual(["walda", "leads", "invoices", "jobs"]);
    expect(SECTIONS).toHaveLength(7);
  });
});

describe("bell sections UI", () => {
  const data = () => [
    bell("bot_proposal", "WALDA needs your OK"), bell("bot_proposal", "WALDA needs your OK"),
    bell("sales_nudge", "Quote follow-up call", { metadata: { entity: "quote" } }),
    bell("sales_nudge", "Quote follow-up call", { metadata: { entity: "quote" } }),
    bell("sales_nudge", "Quote follow-up call", { metadata: { entity: "quote" } }),
    bell("sales_nudge", "Quote follow-up call", { metadata: { entity: "quote" } }),
    bell("sales_nudge", "Quote not opened", { metadata: { entity: "quote" } }),
    bell("invoice_ready_to_send", "Invoice INV-041 ready to send"),
    bell("job_schedule", "Job Scheduled"),
  ];

  it("shows labelled sections with counts, newest 3 + Show all N, and no category chips", () => {
    wrap(<NotificationsList notifications={data() as any} onResolve={vi.fn()} onReopen={vi.fn()} onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    const order = screen.getAllByTestId(/^notif-section-(walda|leads|quotes|invoices|jobs|catalogue|other)$/).map((e) => e.getAttribute("data-testid"));
    expect(order).toEqual(["notif-section-walda", "notif-section-quotes", "notif-section-invoices", "notif-section-jobs"]);
    expect(screen.getByTestId("notif-section-count-quotes").textContent).toBe("5");
    const quotes = screen.getByTestId("notif-section-quotes");
    expect(within(quotes).getAllByTestId("notif-mark-handled")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("notif-section-more-quotes"));
    expect(within(quotes).getAllByTestId("notif-mark-handled")).toHaveLength(5);
    expect(screen.queryByText("Calls")).toBeNull();
    expect(screen.getByText("Open")).toBeTruthy();
  });

  it("collapses a section with a tap", () => {
    wrap(<NotificationsList notifications={data() as any} onResolve={vi.fn()} onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("notif-section-toggle-walda"));
    expect(within(screen.getByTestId("notif-section-walda")).queryAllByTestId("notif-mark-handled")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("notif-section-toggle-walda"));
    expect(within(screen.getByTestId("notif-section-walda")).queryAllByTestId("notif-mark-handled")).toHaveLength(2);
  });

  it("section Mark all handled asks first, then marks only that section", () => {
    const onResolve = vi.fn();
    wrap(<NotificationsList notifications={data() as any} onResolve={onResolve} onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("notif-section-mark-all-quotes"));
    expect(onResolve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("notif-section-confirm-yes-quotes"));
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve.mock.calls[0][0]).toHaveLength(5);
    expect(onResolve.mock.calls[0][1]).toBe("handled");
  });

  it("keeps Handled / Not needed on each item and the Handled tab", () => {
    const done = bell("new_lead", "New Lead", { read: true, resolved_at: new Date().toISOString(), resolution: "handled", resolution_note: "Called" });
    wrap(<NotificationsList notifications={data() as any} handled={[done] as any} onResolve={vi.fn()} onReopen={vi.fn()} onMarkAsRead={vi.fn()} onMarkAllRead={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByTestId("notif-mark-dismissed").length).toBeGreaterThan(0);
    fireEvent.click(within(screen.getByTestId("notif-tabs")).getByText("Handled"));
    expect(screen.getByTestId("notif-reopen")).toBeTruthy();
    expect(screen.queryByTestId("notif-sections")).toBeNull();
  });
});
