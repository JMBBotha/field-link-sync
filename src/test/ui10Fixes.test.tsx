import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import StatusPill from "@/components/shared/StatusPill";
import { Checkbox } from "@/components/ui/checkbox";
import { RoutePageSkeleton } from "@/components/ui/skeletons";
import { useBlurValidation } from "@/lib/formValidation";

function BlurFormFixture() {
  const [email, setEmail] = useState("");
  const v = useBlurValidation<"email">({
    email: (val) => (!val.includes("@") ? "Enter a valid email address." : undefined),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        v.validateAll({ email });
      }}
    >
      <input
        id="email"
        aria-label="Email"
        value={email}
        onBlur={(e) => v.handleBlur("email", e.target.value)}
        onChange={(e) => {
          setEmail(e.target.value);
          v.handleChange("email", e.target.value);
        }}
      />
      {v.errors.email && <p role="alert">{v.errors.email}</p>}
      <button type="submit">Save client</button>
    </form>
  );
}

describe("UI 10-fixes shared primitives", () => {
  it("StatusPill renders colour, icon (svg) and status word", () => {
    const { container } = render(<StatusPill status="sent" />);
    expect(screen.getByText("sent")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("Checkbox uses a 44x44 tap target class", () => {
    render(<Checkbox aria-label="Select invoice" />);
    const cb = screen.getByRole("checkbox", { name: "Select invoice" });
    expect(cb.className).toContain("min-h-[44px]");
    expect(cb.className).toContain("min-w-[44px]");
  });

  it("RoutePageSkeleton marks busy loading state", () => {
    render(<RoutePageSkeleton />);
    expect(screen.getByLabelText("Loading page")).toHaveAttribute("aria-busy", "true");
  });

  it("useBlurValidation validates on blur and re-checks live only after an error is shown", () => {
    render(<BlurFormFixture />);
    const input = screen.getByLabelText("Email");
    // Typing before blur does not show an error
    fireEvent.change(input, { target: { value: "not-an-email" } });
    expect(screen.queryByRole("alert")).toBeNull();
    // Leaving the field validates on blur
    fireEvent.blur(input);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid email address.");
    // Fixing the value re-checks live and clears immediately
    fireEvent.change(input, { target: { value: "johan@0800becool.co.za" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
