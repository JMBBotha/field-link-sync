import { describe, expect, it } from "vitest";
import { STATUS_BAR, statusBarColor, statusBarKind } from "@/lib/statusBarChrome";
import { readFileSync } from "fs";

describe("iPhone status-bar chrome", () => {
  it("treats staff routes as app chrome and login as its own canvas", () => {
    expect(statusBarKind("/admin")).toBe("app");
    expect(statusBarKind("/admin/jobs")).toBe("app");
    expect(statusBarKind("/field")).toBe("app");
    expect(statusBarKind("/dev/role-homes")).toBe("app");
    expect(statusBarKind("/login")).toBe("auth");
    expect(statusBarKind("/")).toBe("auth");
    expect(statusBarKind("/quote/abc")).toBe("page");
  });

  it("matches the header teal on staff pages and the login canvas when signed out", () => {
    expect(statusBarColor("app", { dark: false, v7Shell: true })).toBe(STATUS_BAR.light);
    expect(statusBarColor("app", { dark: true, v7Shell: false })).toBe(STATUS_BAR.dark);
    expect(statusBarColor("app", { dark: true, v7Shell: true })).toBe(STATUS_BAR.v7Dark);
    expect(statusBarColor("auth", { dark: false, v7Shell: false })).toBe(STATUS_BAR.authLight);
    expect(statusBarColor("auth", { dark: true, v7Shell: false })).toBe(STATUS_BAR.authDark);
    expect(STATUS_BAR.authDark).toBe("#293A50");
    expect(STATUS_BAR.light).toBe("#136386");
  });

  it("keeps phone header content below the iOS fade and desktop padding on the safe area only", () => {
    const header = readFileSync("src/components/admin/NewAdminHeader.tsx", "utf8");
    const shell = readFileSync("src/components/v8/V8FieldShell.tsx", "utf8");
    const css = readFileSync("src/components/v8/v8.css", "utf8");
    expect(header).not.toContain('paddingTop: "env(safe-area-inset-top, 0px)"');
    expect(shell).not.toContain('paddingTop: "env(safe-area-inset-top, 0px)"');
    expect(css).toContain("--fl-header-fade:16px");
    expect(css).toContain("html.fl-auth-page,html.fl-auth-page body{background-color:var(--fl-status-bar,#EEF3F8)}");
  });
});
