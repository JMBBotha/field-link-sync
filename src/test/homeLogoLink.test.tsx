import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HomeLogoLink, staffHomePath } from "@/components/shared/HomeLogoLink";

describe("company logo returns Home", () => {
  it("sends field pages to Field Today and other staff pages to Admin Home", () => {
    expect(staffHomePath("/field/schedule")).toBe("/field");
    expect(staffHomePath("/admin/invoices")).toBe("/admin");
    expect(staffHomePath("/admin/quote-builder")).toBe("/admin");
  });

  it("navigates from an inner admin page to Home", () => {
    render(
      <MemoryRouter initialEntries={["/admin/invoices"]}>
        <Routes>
          <Route path="/admin/invoices" element={<HomeLogoLink data-testid="header-logo"><img alt="Company" /></HomeLogoLink>} />
          <Route path="/admin" element={<div data-testid="went-home">Home</div>} />
        </Routes>
      </MemoryRouter>,
    );
    const link = screen.getByTestId("header-logo");
    expect(link).toHaveAttribute("href", "/admin");
    expect(link).toHaveAttribute("aria-label", "Go to Home");
    fireEvent.click(link);
    expect(screen.getByTestId("went-home")).toBeTruthy();
  });
});
