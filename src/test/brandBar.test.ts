import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { BRAND_BAR } from "@/hooks/useTheme";

const src = (p: string) => readFileSync(p, "utf8");

const CHROME = [
  "src/components/admin/AdminLayout.tsx",
  "src/components/admin/NewAdminHeader.tsx",
  "src/components/v8/V8FieldShell.tsx",
  "src/components/v8/V8Sidebar.tsx",
  "src/components/Footer.tsx",
  "src/components/admin/AdminSidebar.tsx",
  "src/components/admin/AdminBottomNav.tsx",
  "src/components/classic/ClassicAdminBottomNav.tsx",
  "src/components/FieldAgentBottomNav.tsx",
  "src/components/shared/HeaderSearchButton.tsx",
];

/** Old bar fills that made the header, footer, sidebar and search feel like different blues. */
const OLD_BAR_FILLS = [
  "dark:bg-[#0b1a2e]",
  "dark:from-[#070e1a]",
  "dark:via-[#153258]",
  "dark:to-[#08111f]",
  "dark:from-[#0b1a2e]",
  "dark:to-[#08111f]",
  "bg-[#1590D6]",
  "from-[#1AA7EC]",
  "to-[#1590D6]",
  "border-[#006699]",
  "from-slate-800",
  "to-slate-900",
  "from-[#0a1628]",
  "via-[#0f2240]",
  "to-[#0a1628]",
];

describe("brand-bar chrome tokens", () => {
  const css = src("src/components/v8/v8.css");
  const html = src("index.html");
  const theme = src("src/hooks/useTheme.ts");

  it("defines one bar colour per mode and aliases the V8 bar tokens to it", () => {
    expect(css).toContain("--brand-bar:#3D9BEB");
    expect(css).toContain("--brand-bar-hover:#2F86D1");
    expect(css).toContain("--brand-bar-active:#2F86D1");
    expect(css).toContain("--brand-bar-bd:#2F86D1");
    expect(css).toContain("--brand-bar-pill:rgba(255,255,255,.15)");
    expect(css).toContain("--brand-bar-pill-hover:rgba(255,255,255,.25)");
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar:#0B1A2E/s);
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar-hover:#153258/s);
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar-bd:#1F3550/s);
    expect(css).toContain("--v8-bar:var(--brand-bar)");
    expect(css).toContain("--v8-top:var(--brand-bar)");
    expect(css).toContain("--v8-bar-bd:var(--brand-bar-bd)");
    expect(BRAND_BAR.light).toBe("#3D9BEB");
    expect(BRAND_BAR.dark).toBe("#0B1A2E");
  });

  it("paints the header, tabs, halo, status-bar strip and iPhone theme-color from the token", () => {
    expect(css).toContain(".v8-bar-hdr{background:var(--brand-bar)!important");
    expect(css).not.toContain(".dark .v8-bar-hdr{background:var(--v8-top)!important");
    expect(css).toContain(".v8-tabs{background:var(--brand-bar)");
    expect(css).not.toContain(".dark .v8-tabs{background:var(--v8-side)");
    expect(css).toContain("background-color: var(--brand-bar)");
    expect(css).toContain("body::before{content:\"\";position:fixed;top:0;left:0;right:0;height:env(safe-area-inset-top,0px);background:var(--brand-bar)");
    expect(css).not.toContain("background:#3D9BEB;z-index:2147483000");
    expect(html).toContain('<meta name="theme-color" content="#3D9BEB"');
    expect(html).toContain('setAttribute("content", "#0B1A2E")');
    expect(theme).toContain("syncThemeColor");
    expect(theme).toContain('getPropertyValue("--brand-bar")');
  });

  it("routes every chrome bar through the tokens and drops the old mixed fills", () => {
    for (const file of CHROME) {
      const text = src(file);
      for (const fill of OLD_BAR_FILLS) {
        expect(text, `${file} still has ${fill}`).not.toContain(fill);
      }
    }
    expect(src("src/components/admin/AdminLayout.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/admin/NewAdminHeader.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/v8/V8FieldShell.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/Footer.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/Footer.tsx")).not.toContain("bg-primary");
    expect(src("src/components/admin/AdminSidebar.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/shared/HeaderSearchButton.tsx")).toContain("bg-[var(--brand-bar-pill)]");
    expect(src("src/components/classic/ClassicAdminBottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/components/admin/AdminBottomNav.tsx")).toContain("v8-tabs");
  });
});
