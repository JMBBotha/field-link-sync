import { describe, expect, it } from "vitest";
import { buildJobCard, countdownLabel, filterJobCards, jobCardCounts, stepIndex } from "@/lib/jobCards";

const now = new Date("2026-12-16T10:00:00+02:00");

describe("job cards", () => {
  it("maps status to steps", () => {
    expect(stepIndex("scheduled")).toBe(0);
    expect(stepIndex("dispatched")).toBe(1);
    expect(stepIndex("in_progress")).toBe(2);
    expect(stepIndex("completed")).toBe(4);
  });

  it("countdown reads ahead and late", () => {
    expect(countdownLabel("2026-12-16T12:00:00+02:00", now)).toEqual({ label: "in 2 hours", late: false });
    expect(countdownLabel("2026-12-15T10:00:00+02:00", now)).toEqual({ label: "1 day late", late: true });
    expect(countdownLabel("2026-12-16T10:20:00+02:00", now)).toEqual({ label: "in 20 min", late: false });
    expect(countdownLabel(null, now)).toBeNull();
  });

  it("builds an on-site card", () => {
    const c = buildJobCard({ id: "j1", title: "Installation, 3 wall units", job_type: "installation", status: "in_progress", scheduled_for: "2026-12-16T08:00:00+02:00", started_at: "2026-12-16T08:10:00+02:00", clientName: "Client 12", place: "Bellville", assignees: ["Tech A", "Tech B"] }, now);
    expect(c).toMatchObject({ statusLabel: "On site", stepsDone: 2, stepsTotal: 4, percent: 50, nextStep: "Finish and sign off", countdown: null, late: false, icon: "install", filter: "on_site" });
    expect(c.assignees.map((a) => a.initials)).toEqual(["TA", "TB"]);
    expect(c.sub).toBe("Client 12, Bellville");
  });

  it("marks a booked job that should have started as late, in orange", () => {
    const c = buildJobCard({ id: "j7", title: "Ducted install", status: "scheduled", scheduled_for: "2026-12-15T08:00:00+02:00", assignees: ["Tech A"] }, now);
    expect(c).toMatchObject({ late: true, statusLabel: "Late", statusTone: "orange", nextStep: "Head out to the job", countdown: "1 day late" });
  });

  it("asks for a technician when nobody is assigned", () => {
    const c = buildJobCard({ id: "j9", status: "scheduled", scheduled_for: "2026-12-17T08:00:00+02:00", assignees: [] }, now);
    expect(c.nextStep).toBe("Assign a technician");
    expect(c.nextWhen).toBe("Tomorrow, 08:00");
    expect(c.countdown).toBe("in 22 hours");
  });

  it("filters and counts", () => {
    const cards = [
      buildJobCard({ id: "a", status: "in_progress", assignees: ["T"] }, now),
      buildJobCard({ id: "b", status: "scheduled", scheduled_for: "2026-12-15T08:00:00+02:00", assignees: ["T"] }, now),
      buildJobCard({ id: "c", status: "completed", assignees: ["T"] }, now),
    ];
    expect(jobCardCounts(cards)).toEqual({ all: 3, on_site: 1, booked: 1, late: 1, done: 1 });
    expect(filterJobCards(cards, "late").map((c) => c.id)).toEqual(["b"]);
  });
});
