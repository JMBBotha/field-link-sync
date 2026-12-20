import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ExpectedDateTap, fmtSaDate } from "./ExpectedDateTap";

describe("ExpectedDateTap", () => {
  it("reads dates as day then month, never month/day", () => {
    expect(fmtSaDate("2026-12-01")).toBe("1 Dec 2026");
    expect(fmtSaDate("2026-12-01")).not.toMatch(/12\/01/);
  });

  it("taps the date, picks a new day, and saves without a long edit flow", () => {
    render(<ExpectedDateTap preview invoiceId="inv-1" part="retention" date="2026-12-01" label="Retention expected" />);
    fireEvent.click(screen.getByTestId("expected-date-tap-retention"));
    expect(screen.getByTestId("expected-date-picked-retention")).toHaveTextContent("1 Dec 2026");
    fireEvent.change(screen.getByLabelText("Retention expected day"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Retention expected month"), { target: { value: "01" } });
    fireEvent.change(screen.getByLabelText("Retention expected year"), { target: { value: "2027" } });
    fireEvent.click(screen.getByTestId("expected-date-save-retention"));
    expect(screen.getByTestId("expected-date-tap-retention")).toHaveTextContent("Retention expected 20 Jan 2027");
  });
});
