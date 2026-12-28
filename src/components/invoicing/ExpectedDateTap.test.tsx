import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ExpectedDateTap, fmtSaDate } from "./ExpectedDateTap";

const wrap = (node: ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("ExpectedDateTap", () => {
  it("reads dates as day then month, never month/day", () => {
    expect(fmtSaDate("2026-12-01")).toBe("1 Dec 2026");
    expect(fmtSaDate("2026-12-01")).not.toMatch(/12\/01/);
  });

  it("taps the date, picks a new day, and saves without a long edit flow", () => {
    wrap(<ExpectedDateTap preview invoiceId="inv-1" part="retention" date="2026-12-01" label="Retention expected" />);
    fireEvent.click(screen.getByTestId("expected-date-tap-retention"));
    expect(screen.getByTestId("expected-date-picked-retention")).toHaveTextContent("1 Dec 2026");
    fireEvent.change(screen.getByLabelText("Retention expected day"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Retention expected month"), { target: { value: "01" } });
    fireEvent.change(screen.getByLabelText("Retention expected year"), { target: { value: "2027" } });
    fireEvent.click(screen.getByTestId("expected-date-save-retention"));
    expect(screen.getByTestId("expected-date-tap-retention")).toHaveTextContent("Retention expected 20 Jan 2027");
  });

  it("keeps a chosen year when no date is set yet, then saves day, month and year", () => {
    wrap(<ExpectedDateTap preview invoiceId="inv-1" part="retention" date={null} label="Retention expected" />);
    fireEvent.click(screen.getByTestId("expected-date-tap-retention"));
    const year = screen.getByLabelText("Retention expected year") as HTMLSelectElement;
    expect([...year.options].map((option) => option.value)).toEqual(["", "2024", "2025", "2026", "2027", "2028", "2029", "2030", "2031", "2032", "2033", "2034", "2035"]);
    fireEvent.change(year, { target: { value: "2027" } });
    expect(year.value).toBe("2027");
    fireEvent.change(screen.getByLabelText("Retention expected day"), { target: { value: "16" } });
    fireEvent.change(screen.getByLabelText("Retention expected month"), { target: { value: "12" } });
    expect(screen.getByTestId("expected-date-picked-retention")).toHaveTextContent("16 Dec 2027");
    fireEvent.click(screen.getByTestId("expected-date-save-retention"));
    expect(screen.getByTestId("expected-date-tap-retention")).toHaveTextContent("Retention expected 16 Dec 2027");
  });
});
