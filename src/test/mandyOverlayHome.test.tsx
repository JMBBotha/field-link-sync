import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MandyDockView } from "@/components/mandy/MandyDockView";

const today = {
  pending_leads: 0,
  overdue_followups: 14,
  jobs_today: 0,
  paid_awaiting_review: 7,
  open_holes: 0,
};

const nudge = {
  kind: "followup",
  title: "Overdue follow-up",
  body: "CAPE ESTATES PAARL (Pty) Ltd · 0000084",
  action: "Review",
  href: "/admin/estimates/demo",
};

function renderHome(handlers: Partial<Parameters<typeof MandyDockView>[0]> = {}) {
  return render(
    <MandyDockView
      botName="Mandy"
      mode="default"
      phase="idle"
      level={0}
      heard=""
      reply=""
      choices={[]}
      confirm={null}
      typed=""
      muted={false}
      live={false}
      today={today}
      nudge={nudge}
      home
      onTyped={() => undefined}
      onClose={() => undefined}
      onToggleMute={() => undefined}
      onMic={() => undefined}
      onSend={() => undefined}
      onChoice={() => undefined}
      onConfirm={() => undefined}
      onCancelConfirm={() => undefined}
      onStop={() => undefined}
      onReconnect={() => undefined}
      {...handlers}
    />,
  );
}

describe("Mandy overlay home controls", () => {
  it("sends Review, Not now, Today tiles, and chips to their handlers", async () => {
    const onNudge = vi.fn();
    const onDismissNudge = vi.fn();
    const onTodayStat = vi.fn();
    const onChip = vi.fn();
    renderHome({ onNudge, onDismissNudge, onTodayStat, onChip });

    fireEvent.click(screen.getByTestId("mandy-nudge-review"));
    fireEvent.click(screen.getByTestId("mandy-nudge-later"));
    fireEvent.click(screen.getByTestId("mandy-stat-overdue-follow-ups"));
    fireEvent.click(screen.getByTestId("mandy-open-holes"));
    fireEvent.click(screen.getByTestId("mandy-chip-brief"));

    expect(onNudge).toHaveBeenCalledTimes(1);
    expect(onDismissNudge).toHaveBeenCalledTimes(1);
    expect(onTodayStat).toHaveBeenCalledWith("overdue_followups");
    expect(onTodayStat).toHaveBeenCalledWith("open_holes");
    expect(onChip).toHaveBeenCalledWith("Give me the morning brief");
  });
});
