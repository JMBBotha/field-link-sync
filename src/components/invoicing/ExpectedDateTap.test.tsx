import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ExpectedDateTap } from "./ExpectedDateTap";

describe("ExpectedDateTap", () => {
  it("taps the date, picks a new day, and saves without a long edit flow", () => {
    render(<ExpectedDateTap preview invoiceId="inv-1" part="retention" date="2026-12-01" label="Retention expected" />);
    fireEvent.click(screen.getByTestId("expected-date-tap-retention"));
    fireEvent.change(screen.getByLabelText("Retention expected date"), { target: { value: "2027-01-20" } });
    fireEvent.click(screen.getByTestId("expected-date-save-retention"));
    expect(screen.getByTestId("expected-date-tap-retention")).toHaveTextContent("Retention expected 20 Jan");
  });
});
