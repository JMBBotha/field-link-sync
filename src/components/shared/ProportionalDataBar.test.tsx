import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";

describe("ProportionalDataBar", () => {
  it("renders a meter with the real percent, tabular readout, and accessible name", () => {
    render(<ProportionalDataBar percent={70} label="70% paid" ariaLabel="70 percent paid" />);
    const meter = screen.getByRole("meter", { name: "70 percent paid" });
    expect(meter).toHaveAttribute("aria-valuenow", "70");
    expect(screen.getByText("70% paid")).toHaveClass("tabular-nums");
    expect(meter.querySelector(".fl-bar-fill")).toHaveStyle({ width: "70%" });
  });

  it("clamps overflow and marks the urgent accent", () => {
    render(<ProportionalDataBar percent={140} label="2 of 4 steps" ariaLabel="Job steps" accent="urgent" />);
    const meter = screen.getByRole("meter");
    expect(meter).toHaveAttribute("aria-valuenow", "100");
    expect(meter).toHaveAttribute("data-accent", "urgent");
  });
});
