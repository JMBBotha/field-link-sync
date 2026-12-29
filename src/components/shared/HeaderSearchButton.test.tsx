import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import HeaderSearchButton, { headerSearchShortcut } from "./HeaderSearchButton";

const src = (p: string) => readFileSync(p, "utf8");

describe("headerSearchShortcut", () => {
  it("shows ⌘K on Apple platforms and Ctrl K otherwise", () => {
    expect(headerSearchShortcut("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("⌘K");
    expect(headerSearchShortcut("iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("⌘K");
    expect(headerSearchShortcut("Win32", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Ctrl K");
    expect(headerSearchShortcut("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)")).toBe("Ctrl K");
  });
});

describe("HeaderSearchButton", () => {
  it("is a single pill: translucent fill, rounded-full, 40px phone target, Search label from sm", () => {
    const { getByTestId } = render(<HeaderSearchButton onSearch={() => undefined} />);
    const btn = getByTestId("header-search");
    expect(btn.className).toContain("rounded-full");
    expect(btn.className).toContain("bg-[var(--brand-bar-pill)]");
    expect(btn.className).toContain("hover:bg-[var(--brand-bar-pill-hover)]");
    expect(btn.className).toContain("min-h-[44px]");
    expect(btn.className).toContain("min-w-[44px]");
    expect(btn.className).toContain("sm:min-h-[44px]");
    expect(btn.textContent).toContain("Search");
    const kbd = btn.querySelector("kbd");
    expect(kbd).toBeTruthy();
    expect(kbd?.className).toContain("[@media(min-width:1024px)_and_(pointer:fine)]:inline");
    expect(kbd?.className).not.toContain("border");
    expect(kbd?.className).toContain("hidden");
  });

  it("keeps click behaviour: one control opens search", () => {
    const onSearch = vi.fn();
    render(<HeaderSearchButton onSearch={onSearch} />);
    fireEvent.click(screen.getByTestId("header-search"));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});

describe("header search is wired into both top bars", () => {
  it("V8 (NewAdminHeader) uses HeaderSearchButton", () => {
    // The Classic header lived in AdminLayout and is gone (14 Dec 2026); only the V8 header remains.
    expect(src("src/components/admin/AdminLayout.tsx")).not.toContain("<header");
    expect(src("src/components/admin/NewAdminHeader.tsx")).toContain("HeaderSearchButton");
  });

  it("hides the header Search button on phones and keeps a Search row in the More drawer", () => {
    const header = src("src/components/admin/NewAdminHeader.tsx");
    expect(header).toContain('className={cn("max-md:hidden", lg)}');
    expect(header).not.toContain('data-testid="header-menu"');
    const sidebar = src("src/components/v8/V8Sidebar.tsx");
    expect(sidebar).toContain('data-testid="v8-drawer-search"');
    expect(sidebar).toContain("onSearch(); onMobileClose?.();");
  });
});
