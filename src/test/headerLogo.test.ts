import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { V8_HEADER_LOGO_CLASS, V8_HEADER_ROW_CLASS } from "@/components/shared/v8HeaderLogo";

const src = (p: string) => readFileSync(p, "utf8");

describe("V8 top bar company logo", () => {
  it("shows an object-contain mark at every width, sized to leave the phone controls on screen", () => {
    expect(V8_HEADER_LOGO_CLASS).toContain("object-contain");
    expect(V8_HEADER_LOGO_CLASS).not.toContain("object-cover");
    expect(V8_HEADER_LOGO_CLASS).not.toContain("lg:hidden");
    expect(V8_HEADER_LOGO_CLASS).toContain("h-16");
    expect(V8_HEADER_LOGO_CLASS).toContain("max-md:h-11");
    expect(V8_HEADER_LOGO_CLASS).toContain("max-md:min-w-[7rem]");
    expect(V8_HEADER_LOGO_CLASS).toContain("max-md:max-w-[9.5rem]");
    expect(V8_HEADER_LOGO_CLASS).not.toContain("max-md:h-[4.25rem]");
    expect(V8_HEADER_LOGO_CLASS).not.toContain("max-md:max-w-[13.75rem]");
    expect(V8_HEADER_LOGO_CLASS).not.toMatch(/\bh-9\b/);
    expect(V8_HEADER_ROW_CLASS).toContain("h-[4.5rem]");
    expect(V8_HEADER_ROW_CLASS).toContain("lg:h-16");
    expect(V8_HEADER_ROW_CLASS).toContain("min-w-0");

    const header = src("src/components/admin/NewAdminHeader.tsx");
    expect(header).toContain('data-testid="header-logo"');
    expect(header).toContain("HomeLogoLink");
    expect(header).toContain("V8_HEADER_LOGO_CLASS");
    expect(header).not.toMatch(/header-logo" className="[^"]*lg:hidden/);
    // Phone header: logo on the far left, then Back on sub-pages. Bottom More opens the drawer.
    expect(header).not.toContain('data-testid="header-menu"');
    expect(header).not.toContain('aria-label="Menu"');
    expect(header.indexOf('data-testid="header-logo"')).toBeLessThan(header.indexOf("<BackButton"));

    const shell = src("src/components/v8/V8FieldShell.tsx");
    expect(shell).toContain('data-testid="header-logo"');
    expect(shell).toContain("HomeLogoLink");
    expect(shell).toContain("V8_HEADER_LOGO_CLASS");
    expect(shell).toContain('data-testid="v8-field-top-bar"');
    expect(shell.indexOf('data-testid="header-logo"')).toBeLessThan(shell.indexOf("<BackButton"));
    // Sidebar layout preview: the sidebar runs the full height and the bar sits over the content column.
    expect(shell.indexOf("<V8Sidebar")).toBeLessThan(shell.indexOf("v8-field-top-bar"));

    const css = src("src/components/v8/v8.css");
    expect(css).toContain("--brand-bar:#136386");
    expect(css).toContain("--v8-top:var(--brand-bar)");
    expect(css).toContain(".v8-richer-halo .v8-logo-light");
    expect(css).toContain("display: none !important");

    const sidebar = src("src/components/v8/V8Sidebar.tsx");
    expect(sidebar).toContain("HomeLogoLink");
    expect(sidebar).toContain('data-testid="v8-home-logo"');
    expect(sidebar).toContain('className="v8-band-logo"');
    // Expanded sidebar mark fills the band beside the collapse button; height stays capped for tall company logos.
    expect(css).toContain('.v8-richer-halo .v8-band > [data-testid="v8-home-logo"]');
    expect(css).toMatch(/\.v8-richer-halo \.v8-band-logo \{[^}]*max-height: 56px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-band-logo \{[^}]*max-width: 100%/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-band-logo \{[^}]*object-fit: contain/);
    expect(css).not.toMatch(/\.v8-richer-halo \.v8-band-logo \{[^}]*height: 44px/);
    expect(css).not.toContain("max-width: calc(100% - 48px)");
    const classic = src("src/components/admin/AdminSidebar.tsx");
    expect(classic).toContain('handleNav("/admin")');
    expect(classic).not.toContain('handleNav(isSalesRep ? "/admin" : "/admin/settings")');
  });
});
