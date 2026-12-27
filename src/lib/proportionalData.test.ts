import { describe, expect, it } from "vitest";
import {
  cardAccent,
  clampPercent,
  invoicePaymentProgress,
  jobCompletionProgress,
  jobStatusProgress,
  quoteStageProgress,
  scheduleDurationProgress,
  visitDurationMinutes,
  WORKDAY_MINUTES,
} from "@/lib/proportionalData";

describe("proportional data helpers", () => {
  it("clamps percents and rejects non-finite values", () => {
    expect(clampPercent(-4)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(clampPercent(37.5)).toBe(37.5);
  });

  it("maps schedule duration against a 480 minute workday", () => {
    expect(WORKDAY_MINUTES).toBe(480);
    expect(visitDurationMinutes("09:00", "11:00")).toBe(120);
    const twoHours = scheduleDurationProgress("09:00", "11:00");
    expect(twoHours.minutes).toBe(120);
    expect(twoHours.percent).toBe(25);
    expect(twoHours.label).toBe("2 h");
    expect(twoHours.ariaLabel).toMatch(/workday/);
    expect(scheduleDurationProgress("08:00", "17:00").percent).toBe(100);
    expect(scheduleDurationProgress("11:00", "09:00").percent).toBe(0);
    expect(scheduleDurationProgress(null, "10:00").minutes).toBe(0);
  });

  it("maps job completion from real step counts and status", () => {
    expect(jobCompletionProgress(2, 4)).toMatchObject({ done: 2, total: 4, percent: 50, label: "2 of 4 steps" });
    expect(jobCompletionProgress(0, 0).percent).toBe(0);
    expect(jobCompletionProgress(9, 4).percent).toBe(100);
    expect(jobStatusProgress("in_progress").percent).toBe(50);
    expect(jobStatusProgress("completed").percent).toBe(100);
    expect(jobStatusProgress("scheduled").percent).toBe(0);
  });

  it("maps quote stage from status and timestamps", () => {
    expect(quoteStageProgress({ status: "draft" }).percent).toBe(0);
    expect(quoteStageProgress({ status: "sent" }).percent).toBe(25);
    expect(quoteStageProgress({ status: "sent", viewed_at: "2026-12-18T10:00:00Z" }).percent).toBe(50);
    expect(quoteStageProgress({ status: "accepted" }).percent).toBe(75);
    expect(quoteStageProgress({ status: "accepted", deposit_paid: true }).percent).toBe(100);
    expect(quoteStageProgress({ status: "accepted", variation_job_id: "job-1" }).percent).toBe(100);
    expect(quoteStageProgress({ status: "declined", sent_at: "2026-12-01T10:00:00Z" }).percent).toBe(25);
  });

  it("maps invoice paid / total and handles zero totals and over-payment", () => {
    expect(invoicePaymentProgress(0, 12400).percent).toBe(0);
    expect(invoicePaymentProgress(8680, 12400).percent).toBe(70);
    expect(invoicePaymentProgress(12400, 12400).percent).toBe(100);
    expect(invoicePaymentProgress(10, 0).percent).toBe(0);
    expect(invoicePaymentProgress(10, -5).percent).toBe(0);
    expect(invoicePaymentProgress(200, 100).percent).toBe(100);
    expect(invoicePaymentProgress(Number.NaN, 100).percent).toBe(0);
  });

  it("reserves the single accent for urgent, then active cards", () => {
    expect(cardAccent({})).toBeNull();
    expect(cardAccent({ selected: true })).toBe("active");
    expect(cardAccent({ inProgress: true })).toBe("active");
    expect(cardAccent({ urgent: true, selected: true })).toBe("urgent");
  });
});
