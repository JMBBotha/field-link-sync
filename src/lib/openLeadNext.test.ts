import { describe, expect, it } from "vitest";
import { archiveDateReached, dateInputToIso, dmyToIso, dueOpenLeadFollowUps, fmtOpenLeadDay, followUpDraft, followupDue, openLeadMarks, plusDaysIso, sentAgoLabel, sentChannelLabel } from "@/lib/openLeadNext";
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
    }), NOW).map((m) => [m.label, m.ago])).toEqual([["Mailed", "Sent 8 days ago"]]);
    expect(openLeadMarks(row({
      id: "s",
      docStatus: "sent",
      sentAt: "2026-12-12T08:00:00+02:00",
      sentChannel: "email",
    }), NOW)[0].ago).toBe("Sent 8 days ago");
    expect(openLeadMarks(row({
      id: "w",
      docStatus: "viewed",
      stage: "Waiting on customer",
      sentAt: "2026-12-10T08:00:00+02:00",
      viewedAt: "2026-12-11T08:00:00+02:00",
      sentChannel: "whatsapp",
    }), NOW).map((m) => [m.label, m.ago])).toEqual([["Sent by WhatsApp · viewed", "Sent 10 days ago"]]);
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
    expect(openLeadMarks(mailed, NOW).map((m) => m.ago || m.label)).toEqual(["Sent 8 days ago", "Follow up 27 Dec 2026", "Archives 10 Jan 2027"]);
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

  it("says how long ago a quote was sent, in Johannesburg days", () => {
    expect(sentAgoLabel("2026-12-20T08:00:00+02:00", NOW)).toBe("Sent today");
    expect(sentAgoLabel("2026-12-19T18:00:00+02:00", NOW)).toBe("Sent yesterday");
    expect(sentAgoLabel("2026-12-10T08:00:00+02:00", NOW)).toBe("Sent 10 days ago");
    expect(sentAgoLabel("2026-11-20T08:00:00+02:00", NOW)).toBe("Sent 30 days ago");
  });

  it("lists a due follow-up and drafts the email without sending it", () => {
    const due = row({
      id: "s",
      customer: "Malona",
      quoteRef: "Q-2026-0048",
      docStatus: "sent",
      sentAt: "2026-12-10T08:00:00+02:00",
      followupAt: "2026-12-20T08:00:00+02:00",
    });
    const later = row({ id: "later", followupAt: "2026-12-27T08:00:00+02:00" });
    expect(dueOpenLeadFollowUps([due, later], NOW).map((item) => item.id)).toEqual(["s"]);
    expect(followUpDraft(due, NOW).body).toContain("sent 10 days ago");
    expect(followUpDraft(due, NOW).body).not.toContain("Kind regards");
    expect(followUpDraft(due, NOW).subject).toContain("Q-2026-0048");
  });
});
