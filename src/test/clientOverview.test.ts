import { describe, expect, it } from "vitest";
import { clientHistory, consentLine, lastVisit, lifetimeInvoiced, openJobs } from "@/lib/clientOverview";

const now = new Date("2026-12-16T10:00:00+02:00");

describe("client overview", () => {
  it("sums live invoices only", () => {
    expect(lifetimeInvoiced([{ id: "a", status: "paid", grand_total: "1000" }, { id: "b", status: "sent", grand_total: 500 }, { id: "c", status: "void", grand_total: 9 }, { id: "d", status: "draft", grand_total: 9 }, { id: "e", status: "paid", grand_total: 9, archived_at: "x" }])).toBe(1500);
  });
  it("finds the last visit", () => {
    expect(lastVisit([{ id: "1", completed_at: "2026-11-01T10:00:00Z" }, { id: "2", status: "scheduled", scheduled_for: "2026-12-20T08:00:00Z" }, { id: "3", status: "in_progress", scheduled_for: "2026-12-16T06:00:00Z" }], now)).toBe("2026-12-16T06:00:00Z");
    expect(lastVisit([], now)).toBeNull();
  });
  it("orders open jobs with on-site first", () => {
    expect(openJobs([{ id: "s", status: "scheduled", scheduled_for: "2026-12-17" }, { id: "o", status: "in_progress" }, { id: "d", status: "completed" }]).map((j) => j.id)).toEqual(["o", "s"]);
  });
  it("builds a short history", () => {
    const h = clientHistory({ jobs: [{ id: "j", title: "Service", completed_at: "2026-12-10T10:00:00Z" }], invoices: [{ id: "i", status: "sent", invoice_number: "INV-1", issue_date: "2026-12-11" }], quotes: [{ id: "q", quote_number: "Q-1", status: "Accepted", created_at: "2026-12-01T10:00:00Z" }] });
    expect(h.map((x) => x.text)).toEqual(["Invoice INV-1", "Job done: Service", "Quote Q-1 (accepted)"]);
  });
  it("words consent plainly", () => {
    expect(consentLine({ data_consent: true, data_consent_date: "2026-03-03T10:00:00Z", notification_opt_in: true })).toEqual({ popia: "POPIA consent given 3 Mar 2026", messages: "Service messages only: on" });
    expect(consentLine({})).toEqual({ popia: "POPIA consent not recorded", messages: "Service messages: not set" });
  });
});
