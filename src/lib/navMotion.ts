/**
 * Pure geometry & motion helpers for tactile active navigation:
 * - Mobile bottom tab bar sliding spring indicator (single-drop active accent)
 * - Desktop sidebar overhead spotlight glow
 */

export const SINGLE_DROP_ACCENT = {
  dark: "#29A9E1",
  light: "#157098",
} as const;

export interface BottomNavIndicatorGeometry {
  visible: boolean;
  /** Left offset as percentage of the tab grid width (0..100). */
  leftPercent: number;
  /** Width of a single tab slot as percentage of the tab grid width (0..100). */
  widthPercent: number;
  /** Active slot index (0-based), or -1 when hidden. */
  index: number;
}

/**
 * Computes the slot-aligned sliding indicator geometry for a uniform-column mobile dock.
 */
export function computeBottomNavIndicator(
  activeIndex: number,
  totalSlots: number,
): BottomNavIndicatorGeometry {
  if (!Number.isInteger(totalSlots) || totalSlots <= 0 || activeIndex < 0 || activeIndex >= totalSlots) {
    return { visible: false, leftPercent: 0, widthPercent: 0, index: -1 };
  }
  const widthPercent = 100 / totalSlots;
  return {
    visible: true,
    leftPercent: activeIndex * widthPercent,
    widthPercent,
    index: activeIndex,
  };
}

export interface SidebarSpotlightGeometry {
  visible: boolean;
  /** Y offset (px) inside the scrollable nav container. */
  top: number;
  /** Height (px) of the active nav item. */
  height: number;
}

export interface SimpleRect {
  top: number;
  height: number;
}

/**
 * Computes the overhead spotlight position inside the desktop sidebar nav list,
 * accounting for the container's current scrollTop.
 */
export function computeSidebarSpotlight(
  containerRect: SimpleRect | null,
  itemRect: SimpleRect | null,
  scrollTop = 0,
): SidebarSpotlightGeometry {
  if (!containerRect || !itemRect || itemRect.height <= 0) {
    return { visible: false, top: 0, height: 0 };
  }
  const top = Math.max(0, Math.round(itemRect.top - containerRect.top + scrollTop));
  const height = Math.round(itemRect.height);
  return { visible: true, top, height };
}

/** Spring config for the tactile mobile bottom-bar pill glide. */
export const NAV_INDICATOR_SPRING = {
  type: "spring" as const,
  stiffness: 460,
  damping: 32,
  mass: 0.85,
};
