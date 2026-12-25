import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import InitialsAvatar from "@/components/shared/InitialsAvatar";

describe("InitialsAvatar", () => {
  it("renders a circle for a person and a rounded square for a company", () => {
    const { rerender, container } = render(<InitialsAvatar name="Johan Botha" size={44} status="online" />);
    const person = container.querySelector(".fl-avatar") as HTMLElement;
    expect(person.dataset.kind).toBe("person");
    expect(person.style.borderRadius).toBe("999px");
    expect(person.textContent).toContain("JB");
    expect(container.querySelector(".fl-avatar-dot")).toBeTruthy();

    rerender(<InitialsAvatar name="Field Lynk" kind="company" size={44} />);
    const company = container.querySelector(".fl-avatar") as HTMLElement;
    expect(company.dataset.kind).toBe("company");
    expect(company.style.borderRadius).toBe("0.5rem");
    expect(container.querySelector(".fl-avatar-dot")).toBeNull();
  });
});
