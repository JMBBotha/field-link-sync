import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { v8More, v8Primary, v8Tabs } from "@/components/v8/v8Nav";

const src = (p: string) => readFileSync(p, "utf8");

/** Option 5 from the approved sidebar sketch. Options 1–4 stay out of the stylesheet. */
const RICHER_HALO =
  "radial-gradient(ellipse 125px 500px at 100% 35%, rgba(255,255,255,.27), transparent 100%), linear-gradient(180deg, transparent, rgba(0,0,0,.13))";

describe("richer-halo tablet and desktop sidebar", () => {
  const css = src("src/components/v8/v8.css");
  const side = src("src/components/v8/V8Sidebar.tsx");
  const harness = src("src/pages/RoleHomeHarness.tsx");
  const app = src("src/App.tsx");
  const frame = src("src/components/v8/roleHome/RoleMapFrame.tsx");
  const layout = src("src/components/admin/AdminLayout.tsx");

  it("paints option 5 on --brand-bar and leaves the rejected washes out", () => {
    expect(css).toContain("background-color: #136386"); // solid Kasboek blue (Johan 15 Dec 2026)
    expect(css).toContain("--brand-bar:#136386");
    expect(css).not.toContain(RICHER_HALO); // gradient removed (Johan 15 Dec 2026)
    expect(css).not.toContain("rgba(255,255,255,.055)");
    expect(css).not.toContain("rgba(255,255,255,.035)");
    expect(css).not.toContain("rgba(255,255,255,.14) 0%");
    expect(css).not.toContain("linear-gradient(180deg, transparent 0%, rgba(0,0,0,.14) 100%)");
    expect(css).toContain("rgba(255,255,255,.26)");
    expect(css).toContain("rgba(255,255,255,.28)");
    expect(css).toContain("border-radius: 14px");
    expect(css).toContain("rgba(255,255,255,.94)");
    expect(css).toContain("rgba(255,255,255,.72)");
    expect(css).toContain("letter-spacing: 2px");
    expect(css).toContain("font-weight: var(--type-weight-semibold)");
  });

  it("styles the persistent sidebar and the harness menu, not the phone drawer", () => {
    expect(side).toContain('className={cn("v8-richer-halo hidden lg:block h-full shrink-0", collapsed ? "w-[88px]" : "w-[240px]")}');
    expect(side).toContain('className="v8-drawer absolute inset-y-0 left-0');
    expect(side).not.toMatch(/v8-drawer[^"]*v8-richer-halo/);
    expect(side).toContain("Field Lynk");
    expect(side).toContain("SYNC");
    expect(side).toContain('data-testid="v8-halo-mark"');
    expect(side).toContain("const { isAdmin } = useRole()");
    expect(side.indexOf("const { isAdmin } = useRole()")).toBeLessThan(side.indexOf("v8Primary(role"));
    expect(harness).toContain('className="v8-richer-halo v8-role-side"');
    expect(harness).toContain("{tablet && <Side");
    expect(harness).not.toContain("linear-gradient(105deg,#e8f7ff,#d9effe)");
    expect(harness).not.toContain('background: "rgba(255,255,255,.94)"');
    expect(harness).toContain('map={sp.get("map") === "1"}');
    expect(frame).toMatch(/map = true/);
    // Sidebar layout preview: the sidebar runs the full height, the header sits over the content column.
    expect(layout.indexOf("<NewAdminHeader")).toBeGreaterThan(0);
    expect(layout.indexOf("<SidebarC")).toBeLessThan(layout.indexOf("<NewAdminHeader"));
  });

  it("uses Kasboek row proportions and keeps the halo chrome", () => {
    expect(css).toMatch(/\.v8-richer-halo \.v8-nav \{[^}]*min-height: 40px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-nav \{[^}]*font-size: var\(--type-body-size\)/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-nav \{[^}]*font-weight: var\(--type-weight-regular\)/);
    expect(css).toContain("border-radius: 14px");
    expect(css).toMatch(/\.v8-side-item \{[^}]*height: 40px/);
    expect(css).toMatch(/\.v8-role-side nav \{[^}]*gap: 0/);
    expect(css).toContain(".v8-drawer button.v8-nav");
    expect(css).toContain("min-height: 40px");
    expect(side).toContain('"flex-1 overflow-y-auto px-2", exp ? "v8-navlist mt-2" : "mt-[13px]"');
    expect(css).not.toContain("min-height: 43px");
    expect(css).not.toContain("height: 43px");
    // Tighter spacing (Johan, 14 Dec): expanded rows 36px with a 2px gap; group headers and sub-links 28px.
    // Option B rail: 60px rows with an 8px gap, 40px footer buttons.
    expect(css).toMatch(/\.v8-richer-halo \.v8-navlist \{[^}]*gap: 2px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-navlist \.v8-nav \{[^}]*min-height: 36px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-groups \.v8-group \{[^}]*min-height: 28px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-subrow \{[^}]*min-height: 28px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-railnav \{[^}]*gap: 8px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-rail-item \{[^}]*height: 60px/);
    expect(css).toMatch(/\.v8-richer-halo \.v8-rail-btn \{[^}]*height: 40px/);
  });

  it("keeps sales off the company live map and keeps the approved primary labels", () => {
    expect(v8Primary("sales").map((l) => l.label)).toEqual(["Home", "Pipeline", "Quotes", "Schedule", "Commissions", "Clients"]);
    expect(v8Primary("admin").map((l) => l.label)).toEqual(["Home", "Clients", "Jobs", "Schedule", "Quotes", "Invoices", "Commissions", "Stock"]);
    expect(v8Primary("sales").some((l) => l.path === "/admin/map")).toBe(false);
    expect(v8More("sales").flatMap((g) => g.links).some((l) => l.path === "/admin/map")).toBe(false);
    expect(v8Tabs("sales").some((l) => l.path === "/admin/map")).toBe(false);
    expect(v8Tabs("admin").some((l) => l.path === "/admin/map")).toBe(false);
    expect(v8More("admin").flatMap((g) => g.links).some((l) => l.path === "/admin/map")).toBe(true);
    expect(app).toContain('path="map" element={<RequireRole allowedRoles={["admin","dispatcher","viewer","field_agent"]} denySalesRep>');
    expect(app).toContain('path="jobs-map" element={<RequireRole allowedRoles={["admin","dispatcher","viewer","field_agent"]} denySalesRep>');
  });
});

describe("sidebar bottom-corner fix (Johan 15 Dec 2026)", () => {
  const css = src("src/components/v8/v8.css");
  const side = src("src/components/v8/V8Sidebar.tsx");
  it("starts the desktop site footer after the sidebar, expanded and collapsed", () => {
    expect(css).toMatch(/body:has\(#v8-sidebar\) footer\.fixed\.bottom-0 \{ left: 240px; \}/);
    expect(css).toMatch(/body:has\(#v8-sidebar\[data-collapsed="true"\]\) footer\.fixed\.bottom-0 \{ left: 88px; \}/);
  });
  it("lets the nav list scroll on its own and fades the cut", () => {
    expect(css).toMatch(/\.v8-richer-halo \.v8-navlist, \.v8-richer-halo \.v8-railnav \{ min-height: 0; \}/);
    expect(css).toContain('.v8-navlist[data-more="true"]');
    expect(side).toContain('data-more={exp && navMore ? "true" : undefined}');
  });
  it("drops the native Create lead tooltip that fell onto Sign out", () => {
    expect(side).not.toMatch(/data-testid="v8-create-lead"[^>]*title="Create lead"/);
  });
  it("uses a solid darker blue in dark mode", () => {
    expect(css).toContain(".dark .v8-richer-halo { background-color: #2B3138; }");
  });
});
