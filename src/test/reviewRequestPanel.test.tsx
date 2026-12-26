import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ReviewRequestPanel from "@/components/jobs/ReviewRequestPanel";
import { ReviewRequestSettingsForm } from "@/components/settings/ReviewRequestSettingsCard";

describe("ReviewRequestPanel", () => {
  const props = {
    status: "completed",
    googleReviewUrl: "https://g.page/r/demo-review",
    companyName: "Cape Air Care",
    customerName: "Thabo Nkosi",
    customerFirstName: "Thabo",
    contact: { email: "thabo@example.com", phone: "0820000000" },
  };

  it("shows the 1-tap send button and message preview on a completed job", () => {
    render(<ReviewRequestPanel {...props} />);
    expect(screen.getByTestId("send-review-request")).toHaveTextContent("Send Review Request");
    expect(screen.getByTestId("review-message-preview")).toHaveTextContent("Hi Thabo,");
    expect(screen.getByTestId("review-message-preview")).toHaveTextContent("https://g.page/r/demo-review");
  });

  it("replaces the button with Review requested after a stamp", () => {
    render(<ReviewRequestPanel {...props} reviewRequestedAt="2026-12-26T12:30:00+02:00" />);
    expect(screen.getByTestId("review-requested-badge")).toHaveTextContent("Review requested");
    expect(screen.queryByTestId("send-review-request")).toBeNull();
  });
});

describe("ReviewRequestSettingsForm", () => {
  it("shows labelled URL and auto-send controls, with auto-send off", async () => {
    const onSave = vi.fn();
    render(
      <ReviewRequestSettingsForm
        url="https://g.page/r/demo-review"
        autoSend={false}
        onUrl={() => {}}
        onAutoSend={() => {}}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText("Google Review URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Auto-send 2 hours after job marked Completed")).toBeInTheDocument();
    expect(screen.getByTestId("auto-review-request")).toHaveAttribute("data-state", "unchecked");
    fireEvent.click(screen.getByTestId("review-settings-save"));
    expect(onSave).toHaveBeenCalled();
  });
});
