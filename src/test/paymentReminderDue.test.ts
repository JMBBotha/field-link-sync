import { describe, it, expect } from "vitest";
import { paymentReminderDecision, pickExpectedDate, fmtWeekdayDay, sastDay } from "@/lib/paymentReminderDue";

const TODAY = "2026-12-18"; // Friday
const base = { status: "sent", balance: 11282.79 };

describe("payment reminder eligibility (invoice 0010036, Johan 18 Dec)", () => {
  it("invoice 0010036: sent by WhatsApp today, expected Monday 21 Dec -> no reminder, calm 'Expected Mon 21 Dec'", () => {
    const d = paymentReminderDecision({ ...base, expectedDate: "2026-12-21", dueDate: "2026-12-25", sentAt: "2026-12-18T11:24:34Z" }, TODAY);
    expect(d.due).toBe(false);
    expect(d.calmLabel).toBe("Expected Mon 21 Dec");
  });
  it("sent today, no expected date -> no reminder", () => {
    const d = paymentReminderDecision({ ...base, dueDate: "2026-12-10", sentAt: "2026-12-18T06:00:00Z" }, TODAY);
    expect(d.due).toBe(false);
    expect(d.reason).toBe("sent_today");
  });
  it("sent late evening UTC still counts as today in SAST", () => {
    expect(sastDay("2026-12-17T22:30:00Z")).toBe("2026-12-18");
  });
  it("future expected payment date (sent earlier) -> no reminder", () => {
    const d = paymentReminderDecision({ ...base, expectedDate: "2026-12-21", dueDate: "2026-12-10", sentAt: "2026-12-15T08:00:00Z" }, TODAY);
    expect(d.due).toBe(false);
    expect(d.calmLabel).toBe("Expected Mon 21 Dec");
  });
  it("expected payment date is today -> not yet overdue", () => {
    expect(paymentReminderDecision({ ...base, expectedDate: TODAY, sentAt: "2026-12-15T08:00:00Z" }, TODAY).due).toBe(false);
  });
  it("expected payment date in the past -> reminder due (even if the terms due date is later)", () => {
    const d = paymentReminderDecision({ ...base, expectedDate: "2026-12-16", dueDate: "2026-12-25", sentAt: "2026-12-12T08:00:00Z" }, TODAY);
    expect(d.due).toBe(true);
  });
  it("no expected date, due date in the future -> no reminder", () => {
    const d = paymentReminderDecision({ ...base, dueDate: "2026-12-25", sentAt: "2026-12-16T08:00:00Z" }, TODAY);
    expect(d.due).toBe(false);
    expect(d.calmLabel).toBe("Due Fri 25 Dec");
  });
  it("no expected date, due date passed -> reminder due", () => {
    expect(paymentReminderDecision({ ...base, dueDate: "2026-12-17", sentAt: "2026-12-10T08:00:00Z" }, TODAY).due).toBe(true);
  });
  it("no expected date and no due date -> no reminder", () => {
    expect(paymentReminderDecision({ ...base, sentAt: "2026-12-10T08:00:00Z" }, TODAY).due).toBe(false);
  });
  it("reminder already sent today -> no second nudge today", () => {
    expect(paymentReminderDecision({ ...base, dueDate: "2026-12-10", sentAt: "2026-12-01T08:00:00Z", finalSentAt: "2026-12-18T07:00:00Z" }, TODAY).due).toBe(false);
  });
  it("paid / closed -> no reminder", () => {
    expect(paymentReminderDecision({ ...base, balance: 0, dueDate: "2026-12-01" }, TODAY).due).toBe(false);
    expect(paymentReminderDecision({ ...base, status: "void", dueDate: "2026-12-01" }, TODAY).due).toBe(false);
  });
  it("expected date priority: pay_expect card, then expected_final_payment_date, then manual due date; terms due date is not 'expected'", () => {
    expect(pickExpectedDate({ payExpectFinal: "2026-12-21", expectedFinalPaymentDate: "2026-12-22" })).toBe("2026-12-21");
    expect(pickExpectedDate({ expectedFinalPaymentDate: "2026-12-22" })).toBe("2026-12-22");
    expect(pickExpectedDate({ dueDate: "2026-12-23", dueDateSource: "manual" })).toBe("2026-12-23");
    expect(pickExpectedDate({ dueDate: "2026-12-25", dueDateSource: "terms", dueDateManual: false })).toBeNull();
  });
  it("weekday label", () => { expect(fmtWeekdayDay("2026-12-21")).toBe("Mon 21 Dec"); });
  it("House 88 retention held until 1 Feb 2027 does not prompt a reminder", () => {
    const d = paymentReminderDecision({
      status: "partially_paid", balance: 3821.33, paid: 72605.46, total: 76426.79, depositAmount: 38213.4,
      notes: "Retention held", retentionDate: "2027-02-01", dueDate: "2026-12-01", sentAt: "2026-11-01T08:00:00Z",
    }, "2026-12-29");
    expect(d.due).toBe(false);
    expect(d.calmLabel).toBe("Retention R 3 821,33 held until 1 Feb 2027");
  });
  it("retention reminder is due only after the retention date", () => {
    expect(paymentReminderDecision({
      status: "partially_paid", balance: 3821.33, paid: 72605.46, total: 76426.79, depositAmount: 38213.4,
      retentionDate: "2026-12-01", dueDate: "2026-11-04", sentAt: "2026-11-01T08:00:00Z",
    }, "2026-12-29").due).toBe(true);
  });
});
