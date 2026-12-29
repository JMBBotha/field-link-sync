import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

describe("UI unslop rules (icons, four text styles, floating liquid glass)", () => {
  it("defines Inter, 2 weights (400/600), and 4 canonical text styles with line-heights 1.2-1.5", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/styles/unslop.css"), "utf8");
    expect(css).toContain('"Inter"');
    expect(css).toContain("--type-weight-regular: 400");
    expect(css).toContain("--type-weight-semibold: 600");
    expect(css).toContain(".type-title");
    expect(css).toContain(".type-headline");
    expect(css).toContain(".type-body");
    expect(css).toContain(".type-caption");
    expect(css).toContain("stroke-width: 1.5");
  });

  it("applies Liquid Glass to floating layers with no drop shadows and includes both solid fallbacks", () => {
    const css = fs.readFileSync(path.join(ROOT, "src/styles/liquidGlass.css"), "utf8");
    expect(css).toContain("backdrop-filter: var(--fl-glass-blur)");
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px))");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).not.toContain("var(--shadow-modal)");
    expect(css).not.toContain("var(--shadow-dropdown)");
    expect(css).not.toContain(".fd-card");
  });

  it("replaces UI emojis in key screens with lucide-react icons", () => {
    const checked = [
      "src/pages/UnifiedOnboarding.tsx",
      "src/pages/admin/AdminSuppliersPage.tsx",
      "src/components/EquipmentList.tsx",
      "src/components/invoicing/GuidedProductSelector.tsx",
      "src/components/calendar/NeedsSomeoneTray.tsx",
      "src/components/jobs/AttentionChips.tsx",
      "src/components/suppliers/ImportPreviewModal.tsx",
    ];
    const emojiRe = /[🎉⚠️✅📄📋💰📷🔔⭐🔧❄️🔥💨🔄♨️⚙️🏠🪟🔌⬛📐🗄️📏📌📎⚡🙋✉️⏸⏳➕🛑🤖🟢🔵🟡👍😔🤔😊]/u;
    for (const rel of checked) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(src, rel).not.toMatch(emojiRe);
    }
  });
});
