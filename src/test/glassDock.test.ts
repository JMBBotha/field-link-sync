import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";

const src = (p: string) => readFileSync(p, "utf8");

describe("docked phone tab bar", () => {
  const css = src("src/components/v8/glassDock.css");
  const dark = src("src/components/dashboard/frosted/dixiDark.css");

  it("docks a full-width bar flush to the bottom edge with blur", () => {
    expect(css).toContain("bottom: 0 !important");
    expect(css).toContain("left: 0 !important");
    expect(css).toContain("right: 0 !important");
    expect(css).toContain("border-radius: 0 !important");
    expect(css).toContain("env(safe-area-inset-bottom, 0px)");
    expect(css).not.toContain("border-radius: 23px");
    expect(css).not.toContain("--fl-dock-lift: 10px");
    expect(css).toContain("backdrop-filter: blur(18px) saturate(140%)");
    expect(css).toContain("-webkit-backdrop-filter: blur(18px) saturate(140%)");
    expect(css).toContain("rgba(255, 255, 255, 0.94)");
    expect(css).toContain("rgba(14, 22, 36, 0.96)");
    expect(css).toContain("#29A9E1");
    expect(css).toContain("#9EB0C8");
    expect(css).toContain("min-height: 48px");
    expect(css).toContain("180ms");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("puts a slim Samsung credit in the dock and hides the separate phone banner", () => {
    expect(css).toContain(".fl-dock-samsung");
    expect(css).toContain("--fl-dock-credit: 16px");
    expect(css).toContain(".fl-scroll-footer {\n    display: none !important;");
    expect(css).toContain("@media (min-width: 1024px)");
    expect(css).toContain(".fl-scroll-footer { display: none; }");
    expect(src("src/components/shared/SamsungDockCredit.tsx")).toContain("Powered by");
    expect(src("src/components/shared/SamsungDockCredit.tsx")).toContain('data-testid="dock-samsung"');
    expect(src("src/components/v8/V8BottomNav.tsx")).toContain("<SamsungDockCredit");
    expect(src("src/components/admin/AdminBottomNav.tsx")).toContain("<SamsungDockCredit");
    expect(src("src/components/FieldAgentBottomNav.tsx")).toContain("<SamsungDockCredit");
    expect(src("src/components/Footer.tsx")).toContain("fl-site-footer");
    expect(src("src/components/Footer.tsx")).toContain("fixed bottom-0");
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
