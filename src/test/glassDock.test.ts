import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";

const src = (p: string) => readFileSync(p, "utf8");

describe("frosted liquid-glass phone dock", () => {
  const css = src("src/components/v8/glassDock.css");
  const dark = src("src/components/dashboard/frosted/dixiDark.css");

  it("floats a rounded glass pill with blur on every phone tab bar", () => {
    expect(css).toContain("border-radius: 23px");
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

  it("scrolls the Samsung footer with the page on phones and keeps the desktop footer fixed", () => {
    expect(css).toContain("Option 2: Samsung footer scrolls with the page");
    expect(css).toContain(".fl-scroll-footer");
    expect(css).toContain("footer.fl-site-footer");
    expect(css).toContain("position: relative !important");
    expect(css).not.toContain("footer.fixed.bottom-0");
    expect(css).toContain("--fl-dock-clear");
    expect(css).toContain("@media (min-width: 1024px)");
    expect(css).toContain(".fl-scroll-footer { display: none; }");
    expect(src("src/components/Footer.tsx")).toContain("fl-site-footer");
    expect(src("src/components/Footer.tsx")).toContain("fixed bottom-0");
    expect(src("src/components/admin/AdminLayout.tsx")).toContain('className="fl-scroll-footer lg:hidden"');
    expect(src("src/components/admin/AdminLayout.tsx")).toContain('className="hidden lg:block"');
    expect(src("src/pages/admin/AdminHomePage.tsx")).toContain("fl-scroll-footer");
    expect(src("src/components/field/FieldShell.tsx")).toContain("fl-scroll-footer");
    expect(src("src/components/v8/V8FieldShell.tsx")).toContain("fl-scroll-footer");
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
