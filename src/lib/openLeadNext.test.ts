import { describe, expect, it } from "vitest";
import { archiveDateReached, dateInputToIso, dmyToIso, fmtOpenLeadDay, followupDue, openLeadMarks, plusDaysIso, sentChannelLabel } from "@/lib/openLeadNext";
import type { OpenLeadRow } from "@/lib/yardView";

const NOW = new Date("2026-12-20T10:00:00+02:00");

const row = (over: Partial<OpenLeadRow> & { id: string }): OpenLeadRow => ({
  kind: "quote",
  customer: "Client",
  stage: "Quoting",
  typeLabel: null,
  quoteRef: "Q-1",
  amountLabel: "R10",
  href: "/admin/estimates/q",
  quoteId: "q",
  leadId: null,
  customerId: null,
  docStatus: "draft",
  ownerId: null,
  lastActivityAt: "2026-12-01",
  stale: false,
  place: null,
  detail: null,
  ...over,
});

describe("open lead next steps", () => {
  it("labels an unsent quote, a mailed quote, and a WhatsApp send", () => {
    expect(openLeadMarks(row({ id: "d" }), NOW).map((m) => m.label)).toEqual(["Needs to be sent"]);
    expect(sentChannelLabel("email", "manual")).toBe("Mailed");
    expect(openLeadMarks(row({
      id: "s",
      docStatus: "sent",
      stage: "Waiting on customer",
      sentAt: "2026-12-12T08:00:00+02:00",
      sentChannel: "email",
      sentMethod: "manual",
    }), NOW).map((m) => m.label)).toEqual(["Mailed · 12 Dec 2026"]);
    expect(openLeadMarks(row({
      id: "w",
      docStatus: "viewed",
      stage: "Waiting on customer",
      sentAt: "2026-12-10T08:00:00+02:00",
      viewedAt: "2026-12-11T08:00:00+02:00",
      sentChannel: "whatsapp",
    }), NOW).map((m) => m.label)).toEqual(["Sent by WhatsApp · 10 Dec 2026 · viewed"]);
  });

  it("shows a future follow-up, a due follow-up, and a scheduled archive", () => {
    const mailed = row({
      id: "s",
      docStatus: "sent",
      stage: "Waiting on customer",
      sentAt: "2026-12-12T08:00:00+02:00",
      sentChannel: "email",
      followupAt: "2026-12-27T08:00:00+02:00",
      archiveAt: "2027-01-10T08:00:00+02:00",
    });
    expect(openLeadMarks(mailed, NOW).map((m) => m.label)).toEqual(["Mailed · 12 Dec 2026", "Follow up 27 Dec 2026", "Archives 10 Jan 2027"]);
    expect(followupDue({ followupAt: "2026-12-20T08:00:00+02:00" }, NOW)).toBe(true);
    expect(openLeadMarks({ ...mailed, followupAt: "2026-12-20T08:00:00+02:00" }, NOW).some((m) => m.label === "Follow-up due")).toBe(true);
    expect(archiveDateReached("2026-12-20T08:00:00+02:00", NOW)).toBe(true);
    expect(archiveDateReached("2026-12-21T08:00:00+02:00", NOW)).toBe(false);
  });

  it("turns the week choices and a picked day into timestamps", () => {
    expect(plusDaysIso(NOW, 7)).toBe(new Date("2026-12-27T10:00:00+02:00").toISOString());
    expect(dateInputToIso("2027-01-10")).toBe(new Date("2027-01-10T08:00:00+02:00").toISOString());
    expect(dateInputToIso("soon")).toBeNull();
  });

  it("reads and shows dates as day/month/year, not the phone locale", () => {
    expect(fmtOpenLeadDay("2027-01-25T08:00:00+02:00")).toBe("25 Jan 2027");
    expect(dmyToIso("25/01/2027")).toBe(new Date("2027-01-25T08:00:00+02:00").toISOString());
    expect(dmyToIso("25/1/2027")).toBe(new Date("2027-01-25T08:00:00+02:00").toISOString());
    expect(dmyToIso("01/25/2027")).toBeNull();
    expect(dmyToIso("31/02/2027")).toBeNull();
  });
});
