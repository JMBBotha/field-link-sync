/**
 * Mandy overlay home actions: tile prompts, Review details, and the READY greeting.
 * Review stays inside the overlay so a tap never navigates under the full-screen sheet.
 */
import type { MandyCard, MandyNudge, MandyToday } from "@/lib/mandy/assistantUi";
import { greetingFor, type GreetingProfile, type GreetingUserMeta } from "@/lib/mandy/greetingFor";

export type MandyHomeStat =
  | "pending_leads"
  | "jobs_today"
  | "overdue_followups"
  | "paid_awaiting_review"
  | "open_holes";

export const HOME_STAT_PROMPTS: Record<MandyHomeStat, string> = {
  pending_leads: "Show pending leads",
  jobs_today: "Show jobs today",
  overdue_followups: "Show overdue follow-ups",
  paid_awaiting_review: "Show paid quotes to review",
  open_holes: "Show open housekeeping items",
};

export function homeStatFallback(stat: MandyHomeStat, today?: MandyToday | null): string {
  if (!today) return "I couldn't load today's figures just now. Please try again.";
  switch (stat) {
    case "pending_leads":
      return `${today.pending_leads} pending lead${today.pending_leads === 1 ? "" : "s"}.`;
    case "jobs_today":
      return `${today.jobs_today} job${today.jobs_today === 1 ? "" : "s"} today.`;
    case "overdue_followups":
      return `${today.overdue_followups} overdue follow-up${today.overdue_followups === 1 ? "" : "s"}.`;
    case "paid_awaiting_review":
      return `${today.paid_awaiting_review} paid quote${today.paid_awaiting_review === 1 ? "" : "s"} to review.`;
    case "open_holes":
      return `${today.open_holes} open housekeeping item${today.open_holes === 1 ? "" : "s"}.`;
  }
}

export function reviewNudgeDetails(nudge: MandyNudge): { userText: string; reply: string; cards: MandyCard[] } {
  const card: MandyCard = {
    kind: nudge.kind === "paid_review" ? "quote" : "quote",
    title: nudge.title,
    subtitle: nudge.body,
    href: nudge.href,
    status: nudge.kind === "paid_review" ? "paid" : "overdue",
    meta: nudge.href ? "Tap to open" : undefined,
  };
  return {
    userText: nudge.action || "Review",
    reply: `${nudge.title}: ${nudge.body}. Tap the card to open it, or ask me what to do next.`,
    cards: [card],
  };
}

export function overlayReadyGreeting(input: {
  profile?: GreetingProfile | null;
  userMeta?: GreetingUserMeta | null;
  today?: MandyToday | null;
  nudge?: MandyNudge | null;
}): string {
  const named = greetingFor(input.profile, input.userMeta);
  const hello = named.replace(/,?\s*what can I do for you\??$/i, "").trim() || "Hi";
  const overdue = input.today?.overdue_followups ?? 0;
  const paid = input.today?.paid_awaiting_review ?? 0;
  if (overdue > 0) {
    const who = input.nudge?.body ? `, including ${input.nudge.body}` : "";
    const noun = overdue === 1 ? "follow-up" : "follow-ups";
    return `${hello}, you have ${overdue} overdue ${noun}${who}. How can I help?`;
  }
  if (paid > 0) {
    const noun = paid === 1 ? "quote is" : "quotes are";
    return `${hello}, ${paid} paid ${noun} waiting for review. How can I help?`;
  }
  return named;
}
