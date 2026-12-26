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
  "src/components/FieldAgentBottomNav.tsx",
  "src/components/shared/HeaderSearchButton.tsx",
];

/** Old bar fills that made the header, footer, sidebar and search feel like different blues. */
const OLD_BAR_FILLS = [
  "dark:bg-[#2b3138]",
  "dark:from-[#070e1a]",
  "dark:via-[#3A4048]",
  "dark:to-[#08111f]",
  "dark:from-[#2b3138]",
  "dark:to-[#08111f]",
  "bg-[#29A9E1]",
  "from-[#29A9E1]",
  "to-[#29A9E1]",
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
    expect(css).toContain("--brand-bar:#136386");
    expect(css).toContain("--brand-bar-hover:#125C7D");
    expect(css).toContain("--brand-bar-active:#125C7D");
    expect(css).toContain("--brand-bar-bd:#125C7D");
    expect(css).toContain("--brand-bar-pill:rgba(255,255,255,.15)");
    expect(css).toContain("--brand-bar-pill-hover:rgba(255,255,255,.25)");
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar:#2B3138/s);
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar-hover:#3A4048/s);
    expect(css).toMatch(/\.dark\{[^}]*--brand-bar-bd:#1F3550/s);
    expect(css).toContain("--v8-bar:var(--brand-bar)");
    expect(css).toContain("--v8-top:var(--brand-bar)");
    expect(css).toContain("--v8-bar-bd:var(--brand-bar-bd)");
    expect(BRAND_BAR.light).toBe("#136386");
    expect(BRAND_BAR.dark).toBe("#2B3138");
  });

  it("paints the header, tabs, halo, status-bar strip and iPhone theme-color from the token", () => {
    expect(css).toContain(".v8-bar-hdr{position:sticky;top:0;padding-top:env(safe-area-inset-top,0px);background:var(--brand-bar)!important");
    expect(css).toContain("background-image:none!important");
    expect(css).not.toContain(".dark .v8-bar-hdr{background:var(--v8-top)!important");
    expect(css).toContain(".v8-tabs{background:var(--brand-bar)");
    expect(css).not.toContain(".dark .v8-tabs{background:var(--v8-side)");
    expect(css).toContain("background-color: #136386"); // sidebar solid Kasboek blue since 15 Dec 2026; header, tabs, footer keep --brand-bar
    expect(css).toContain("#fl-status-fill{position:fixed;top:0;left:0;right:0;height:env(safe-area-inset-top,0px);background:var(--fl-status-bar,var(--brand-bar))");
    expect(css).toContain("@supports (-webkit-touch-callout:none){#fl-status-fill{height:max(16px,env(safe-area-inset-top,0px))}}");
    expect(css).toContain("html.fl-app-chrome,html.fl-app-chrome body{background-color:var(--fl-status-bar,#136386)}");
    expect(css).toContain("@media (max-width:1023px){.v8-bar-hdr{padding-top:calc(env(safe-area-inset-top,0px) + var(--fl-header-fade,16px))}}");
    expect(css).not.toContain("body::before{content:\"\"");
    expect(css).not.toContain("background:#29A9E1;z-index:2147483000");
    expect(html).toContain('id="fl-status-fill"');
    expect(html).toContain('<meta name="theme-color" content="#136386"');
    expect(html).toContain('dark ? "#05080C" : "#EEF3F8"');
    expect(theme).toContain("syncThemeColor");
    expect(theme).toContain("applyStatusBarChrome");
  });

  it("keeps the v7 header a solid fill with no top gradient or wash", () => {
    const frosted = src("src/components/dashboard/frosted/frosted.css");
    const dark = src("src/components/dashboard/frosted/dixiDark.css");
    expect(frosted).toContain(":root.v7-shell:not(.dark) .v8-bar-hdr");
    expect(frosted).toContain("background-image: none !important");
    expect(frosted).not.toContain("linear-gradient(180deg, #157098 0%, #136386 100%)");
    expect(dark).toContain(":root.v7-shell.dark .v8-bar-hdr");
    expect(dark).toContain("background: #2A3B52 !important");
    expect(dark).not.toContain("linear-gradient(180deg, #2A3B52 0%, #223046 100%)");
    expect(dark).toContain(":root.v7-shell.dark #fl-status-fill { background: #2A3B52; }");
    expect(src("src/components/admin/NewAdminHeader.tsx")).toContain("v8-bar-hdr");
    expect(src("src/components/v8/V8FieldShell.tsx")).toContain("v8-bar-hdr");
  });

  it("routes every chrome bar through the tokens and drops the old mixed fills", () => {
    for (const file of CHROME) {
      const text = src(file);
      for (const fill of OLD_BAR_FILLS) {
        expect(text, `${file} still has ${fill}`).not.toContain(fill);
      }
    }
    expect(src("src/components/admin/NewAdminHeader.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/v8/V8FieldShell.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/Footer.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/Footer.tsx")).toContain("fixed bottom-0");
    expect(src("src/components/Footer.tsx")).toContain("fl-site-footer");
    expect(src("src/components/Footer.tsx")).not.toContain("bg-primary");
    expect(src("src/components/admin/AdminSidebar.tsx")).toContain("bg-[var(--brand-bar)]");
    expect(src("src/components/shared/HeaderSearchButton.tsx")).toContain("bg-[var(--brand-bar-pill)]");
    expect(src("src/components/admin/AdminBottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/components/FieldAgentBottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/components/v8/V8BottomNav.tsx")).toContain("v8-tabs");
  });
});
