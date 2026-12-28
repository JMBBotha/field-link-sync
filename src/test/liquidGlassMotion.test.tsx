import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import LiquidGlassFilters, {
  LIQUID_GLASS_FILTER_ID,
  LIQUID_GLASS_PILL_FILTER_ID,
  supportsLiquidGlassRefraction,
} from "@/components/shared/LiquidGlassFilters";
import BottomNavIndicator from "@/components/shared/BottomNavIndicator";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import {
  computeBottomNavIndicator,
  computeSidebarSpotlight,
  SINGLE_DROP_ACCENT,
} from "@/lib/navMotion";
import {
  computeFlipDeltas,
  getStaggerDelayMs,
  isTargetHit,
} from "@/lib/motionFlip";

function mockMatchMedia(matchesMap: Record<string, boolean>) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: !!matchesMap[query],
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.flGlass;
});

describe("1. Real Liquid-Glass Refraction", () => {
  it("mounts a single zero-layout hidden SVG with displacement-map filters", () => {
    render(<LiquidGlassFilters />);
    const svg = screen.getByTestId("fl-liquid-glass-svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("width", "0");
    expect(svg).toHaveAttribute("height", "0");

    const mainFilter = svg.querySelector(`filter#${LIQUID_GLASS_FILTER_ID}`);
    const pillFilter = svg.querySelector(`filter#${LIQUID_GLASS_PILL_FILTER_ID}`);
    expect(mainFilter).not.toBeNull();
    expect(pillFilter).not.toBeNull();
    expect(mainFilter?.querySelector("feTurbulence")).not.toBeNull();
    expect(mainFilter?.querySelector("feDisplacementMap")).not.toBeNull();
  });

  it("falls back cleanly to frosted glass on Safari/Firefox/iOS or under reduced motion", () => {
    mockMatchMedia({});
    vi.stubGlobal("CSS", { supports: vi.fn(() => false) });
    expect(supportsLiquidGlassRefraction()).toBe(false);

    vi.stubGlobal("CSS", { supports: vi.fn(() => true) });
    expect(supportsLiquidGlassRefraction()).toBe(true);

    mockMatchMedia({ "(prefers-reduced-motion: reduce)": true });
    expect(supportsLiquidGlassRefraction()).toBe(false);

    mockMatchMedia({ "(prefers-reduced-transparency: reduce)": true });
    expect(supportsLiquidGlassRefraction()).toBe(false);
  });

  it("wires progressive-enhancement refraction, inner bevels, and reduced-motion guards in CSS", () => {
    const css = readFileSync("src/styles/liquidGlass.css", "utf8");
    expect(css).toContain("@supports (backdrop-filter: url(#fl-liquid-glass))");
    expect(css).toContain("--fl-glass-bevel-light:");
    expect(css).toContain("--fl-glass-bevel-dark:");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain(".fl-modal");
    expect(css).toContain(".fl-dropdown");
    expect(css).toContain(".v8-tabs");
  });
});

describe("2. Tactile Active Nav Motion", () => {
  it("computes uniform mobile dock indicator geometry and hides when inactive", () => {
    expect(computeBottomNavIndicator(0, 5)).toEqual({
      visible: true,
      leftPercent: 0,
      widthPercent: 20,
      index: 0,
    });
    expect(computeBottomNavIndicator(2, 4)).toEqual({
      visible: true,
      leftPercent: 50,
      widthPercent: 25,
      index: 2,
    });
    expect(computeBottomNavIndicator(-1, 5).visible).toBe(false);
    expect(computeBottomNavIndicator(5, 5).visible).toBe(false);
  });

  it("renders the tactile mobile dock indicator with single-drop accent", () => {
    const { rerender } = render(<BottomNavIndicator activeIndex={1} totalSlots={5} />);
    const el = screen.getByTestId("fl-dock-indicator");
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el).toHaveAttribute("data-active-index", "1");
    expect(el.querySelector(".fl-dock-indicator-drop")).not.toBeNull();
    expect(SINGLE_DROP_ACCENT.dark).toBe("#29A9E1");
    expect(SINGLE_DROP_ACCENT.light).toBe("#157098");

    rerender(<BottomNavIndicator activeIndex={-1} totalSlots={5} />);
    expect(screen.queryByTestId("fl-dock-indicator")).toBeNull();
  });

  it("computes desktop sidebar overhead spotlight coordinates with scroll offset", () => {
    expect(
      computeSidebarSpotlight({ top: 100, height: 500 }, { top: 224, height: 42 }, 36),
    ).toEqual({
      visible: true,
      top: 160,
      height: 42,
    });
    expect(computeSidebarSpotlight({ top: 100, height: 500 }, null, 0)).toEqual({
      visible: false,
      top: 0,
      height: 0,
    });
  });
});

describe("3. Dashboard Morphing, Prism Target-Hit Glow & FLIP Glide", () => {
  it("flags prism target-hit only when percent >= 100 and not urgent", () => {
    expect(isTargetHit(100)).toBe(true);
    expect(isTargetHit(124)).toBe(true);
    expect(isTargetHit(99.9)).toBe(false);
    expect(isTargetHit(Number.NaN)).toBe(false);

    const { rerender } = render(
      <ProportionalDataBar percent={100} label="100% target" ariaLabel="Monthly target" accent="active" />,
    );
    expect(screen.getByRole("meter")).toHaveAttribute("data-target-hit", "true");

    rerender(
      <ProportionalDataBar percent={72} label="72% target" ariaLabel="Monthly target" accent="active" />,
    );
    expect(screen.getByRole("meter")).not.toHaveAttribute("data-target-hit");

    rerender(
      <ProportionalDataBar percent={140} label="Overdue" ariaLabel="Overdue" accent="urgent" />,
    );
    expect(screen.getByRole("meter")).not.toHaveAttribute("data-target-hit");
  });

  it("computes inverted FLIP deltas for moved pipeline cards and skips stationary items", () => {
    const prev = new Map([
      ["q1", { left: 10, top: 20 }],
      ["q2", { left: 10, top: 120 }],
      ["q3", { left: 300, top: 20 }],
    ]);
    const next = new Map([
      ["q1", { left: 300, top: 20 }], // moved right 290px -> inverted dx = -290
      ["q2", { left: 10, top: 120.2 }], // below 0.5px threshold -> skipped
      ["q4", { left: 10, top: 220 }], // newly entered -> skipped
    ]);
    const deltas = computeFlipDeltas(prev, next);
    expect(deltas.size).toBe(1);
    expect(deltas.get("q1")).toEqual({ dx: -290, dy: 0 });
  });

  it("staggers dashboard entrances smoothly with a sensible cap", () => {
    expect(getStaggerDelayMs(0)).toBe(0);
    expect(getStaggerDelayMs(3)).toBe(120);
    expect(getStaggerDelayMs(20)).toBe(280);
  });
});
