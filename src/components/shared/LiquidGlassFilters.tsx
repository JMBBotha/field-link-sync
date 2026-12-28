import { useEffect } from "react";

export const LIQUID_GLASS_FILTER_ID = "fl-liquid-glass";
export const LIQUID_GLASS_PILL_FILTER_ID = "fl-liquid-glass-pill";

/** Returns true when the user prefers reduced motion. Safe in SSR/jsdom. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Returns true when the user prefers reduced transparency. Safe in SSR/jsdom. */
export function prefersReducedTransparency(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-transparency: reduce)").matches;
}

/**
 * Progressive-enhancement check for Chromium SVG backdrop-filter refraction.
 * Safari/Firefox/iOS return false and gracefully stay on frosted blur + crisp bevel.
 */
export function supportsLiquidGlassRefraction(): boolean {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return false;
  if (prefersReducedMotion() || prefersReducedTransparency()) return false;
  return CSS.supports("backdrop-filter", `url(#${LIQUID_GLASS_FILTER_ID})`);
}

/**
 * Single global, zero-layout SVG filter host mounted once at the app root.
 * Provides subtle lens-like displacement refraction for Chromium backdrop-filter
 * while keeping foreground typography razor-sharp.
 */
export default function LiquidGlassFilters() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const sync = () => {
      root.dataset.flGlass = supportsLiquidGlassRefraction() ? "refract" : "frosted";
    };
    sync();
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mqMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mqTrans = window.matchMedia("(prefers-reduced-transparency: reduce)");
    mqMotion.addEventListener?.("change", sync);
    mqTrans.addEventListener?.("change", sync);
    return () => {
      mqMotion.removeEventListener?.("change", sync);
      mqTrans.removeEventListener?.("change", sync);
    };
  }, []);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="fl-glass-defs"
      data-testid="fl-liquid-glass-svg"
      style={{ position: "fixed", width: 0, height: 0, pointerEvents: "none", overflow: "hidden" }}
    >
      <defs>
        {/* Main liquid-glass lens refraction for floating docks, modals, drawers & sheets */}
        <filter
          id={LIQUID_GLASS_FILTER_ID}
          x="-5%"
          y="-5%"
          width="110%"
          height="110%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.011 0.017"
            numOctaves={2}
            seed={7}
            result="flNoise"
          />
          <feGaussianBlur in="flNoise" stdDeviation="2.6" result="flSoftLens" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="flSoftLens"
            scale={4.5}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        {/* Lighter rim refraction for popovers, flyouts, dropdowns & floating filter pills */}
        <filter
          id={LIQUID_GLASS_PILL_FILTER_ID}
          x="-5%"
          y="-5%"
          width="110%"
          height="110%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.015 0.022"
            numOctaves={2}
            seed={13}
            result="flPillNoise"
          />
          <feGaussianBlur in="flPillNoise" stdDeviation="2.0" result="flPillLens" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="flPillLens"
            scale={3}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
