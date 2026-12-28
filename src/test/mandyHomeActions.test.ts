import { describe, expect, it } from "vitest";
import { homeStatFallback, overlayReadyGreeting, reviewNudgeDetails, HOME_STAT_PROMPTS } from "@/lib/mandy/homeActions";

const TODAY = {
  pending_leads: 0,
  overdue_followups: 14,
  jobs_today: 0,
  paid_awaiting_review: 7,
  open_holes: 0,
};

describe("Mandy overlay home actions", () => {
  it("maps every Today tile to a chat prompt", () => {
    expect(HOME_STAT_PROMPTS.pending_leads).toMatch(/pending leads/i);
    expect(HOME_STAT_PROMPTS.jobs_today).toMatch(/jobs today/i);
    expect(HOME_STAT_PROMPTS.overdue_followups).toMatch(/overdue follow-ups/i);
    expect(HOME_STAT_PROMPTS.paid_awaiting_review).toMatch(/paid quotes/i);
    expect(HOME_STAT_PROMPTS.open_holes).toMatch(/housekeeping/i);
  });

  it("builds a Review reply and card from the overdue nudge", () => {
    const details = reviewNudgeDetails({
      kind: "followup",
      title: "Overdue follow-up",
      body: "CAPE ESTATES PAARL (Pty) Ltd · 0000084",
      action: "Review",
      href: "/admin/estimates/demo",
    });
    expect(details.userText).toBe("Review");
    expect(details.reply).toContain("CAPE ESTATES PAARL (Pty) Ltd · 0000084");
    expect(details.cards[0]).toMatchObject({
      title: "Overdue follow-up",
      href: "/admin/estimates/demo",
      status: "overdue",
    });
  });

  it("falls back to the live Today counts when chat cannot load a list", () => {
    expect(homeStatFallback("overdue_followups", TODAY)).toBe("14 overdue follow-ups.");
    expect(homeStatFallback("jobs_today", TODAY)).toBe("0 jobs today.");
  });

  it("greets with overdue follow-ups when the day has them", () => {
    expect(overlayReadyGreeting({
      profile: { first_name: "Johan" },
      today: TODAY,
      nudge: { kind: "followup", title: "Overdue follow-up", body: "CAPE ESTATES PAARL (Pty) Ltd · 0000084", action: "Review" },
    })).toBe("Hi Johan, you have 14 overdue follow-ups, including CAPE ESTATES PAARL (Pty) Ltd · 0000084. How can I help?");
  });

  it("asks how it can help when nothing is overdue", () => {
    expect(overlayReadyGreeting({
      profile: { first_name: "Johan" },
      today: { ...TODAY, overdue_followups: 0, paid_awaiting_review: 0 },
    })).toBe("Hi Johan, what can I do for you?");
  });
});
