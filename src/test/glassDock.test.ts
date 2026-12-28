import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";

const src = (p: string) => readFileSync(p, "utf8");

describe("floating phone tab bar", () => {
  const css = src("src/components/v8/glassDock.css");
  const dark = src("src/components/dashboard/frosted/dixiDark.css");

  it("floats a rounded glass pill low above the home indicator", () => {
    expect(css).toContain("--fl-dock-side: 10px");
    expect(css).toContain("--fl-dock-lift: 6px");
    expect(css).toContain("--fl-dock-bottom: max(var(--fl-dock-lift), calc(env(safe-area-inset-bottom, 0px) - 22px))");
    expect(css).toContain("left: var(--fl-dock-side) !important");
    expect(css).toContain("right: var(--fl-dock-side) !important");
    expect(css).toContain("bottom: var(--fl-dock-bottom) !important");
    expect(css).toContain("border-radius: 23px !important");
    expect(css).toContain("padding: 4px 8px !important");
    expect(css).toContain("--fl-dock-clear: calc(var(--fl-dock-bottom) + var(--fl-dock-h) + 12px)");
    expect(css).toContain("--fl-phone-clear: var(--fl-dock-clear)");
    expect(css).not.toContain("bottom: calc(var(--fl-dock-lift) + env(safe-area-inset-bottom, 0px))");
    expect(css).not.toContain("bottom: 0 !important");
    expect(css).not.toContain("border-radius: 0 !important");
    expect(css).not.toContain("--fl-dock-lift: 10px");
    expect(css).toContain("backdrop-filter: blur(18px) saturate(140%)");
    expect(css).toContain("-webkit-backdrop-filter: blur(18px) saturate(140%)");
    expect(css).toContain("rgba(255, 255, 255, 0.82)");
    expect(css).toContain("rgba(14, 22, 36, 0.78)");
    expect(css).toContain("#29A9E1");
    expect(css).toContain("#9EB0C8");
    expect(css).toContain("min-height: 48px");
    expect(css).toContain("180ms");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("keeps Samsung off the mobile dock and on the desktop footer", () => {
    expect(css).not.toContain(".fl-dock-samsung");
    expect(css).not.toContain("--fl-dock-credit");
    expect(css).toContain(".fl-scroll-footer {\n    display: none !important;");
    expect(css).toContain("@media (min-width: 1024px)");
    expect(css).toContain(".fl-scroll-footer { display: none; }");
    expect(existsSync("src/components/shared/SamsungDockCredit.tsx")).toBe(false);
    expect(src("src/components/v8/V8BottomNav.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/components/admin/AdminBottomNav.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/components/FieldAgentBottomNav.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/pages/AdminHomePreviewFixture.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/harnessGlassBar.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/harnessDataBars.tsx")).not.toContain("SamsungDockCredit");
    expect(src("src/components/Footer.tsx")).toContain("fl-site-footer");
    expect(src("src/components/Footer.tsx")).toContain("fixed bottom-0");
    expect(src("src/components/Footer.tsx")).toContain("Powered by");
    expect(src("src/components/admin/AdminLayout.tsx")).toContain('className="hidden lg:block"');
    expect(dark).toContain(".fd-mini.three .fd-mt { padding: 10px 11px; }");
    expect(dark).toContain("#293A50 0%");
    expect(dark).toContain("#17212F 100%");
    expect(dark).toContain("--gp-card-top: #121A2A");
    expect(dark).toContain("--gp-well: #080D16");
  });

  it("wires the shared dock class through every mobile bottom bar", () => {
    expect(src("src/components/v8/V8BottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/components/admin/AdminBottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/components/FieldAgentBottomNav.tsx")).toContain("v8-tabs");
    expect(src("src/pages/AdminHomePreviewFixture.tsx")).toContain("v8-tabs");
    expect(src("src/components/admin/AdminLayout.tsx")).toContain("V8BottomNav");
    expect(src("src/components/v8/V8FieldShell.tsx")).toContain("<V8BottomNav");
    expect(src("src/main.tsx")).toContain("glassDock.css");
  });
});
