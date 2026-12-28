import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { computeBottomNavIndicator, NAV_INDICATOR_SPRING } from "@/lib/navMotion";

interface BottomNavIndicatorProps {
  /** 0-based index of the active tab, or -1 if none is active. */
  activeIndex: number;
  /** Total number of columns in the bottom dock grid (including More/Menu). */
  totalSlots: number;
}

/**
 * Tactile spring-driven active indicator for the floating liquid-glass mobile dock.
 * Glides smoothly to the active tab with a subtle squash-and-settle dip, keeping
 * Field Lynk's single-drop active accent rule and snapping instantly when
 * prefers-reduced-motion is enabled.
 */
export default function BottomNavIndicator({ activeIndex, totalSlots }: BottomNavIndicatorProps) {
  const reduced = useReducedMotion();
  const geo = computeBottomNavIndicator(activeIndex, totalSlots);
  const prevIndex = useRef(activeIndex);
  const [pulseKey, setPulseKey] = useState(0);

  useEffect(() => {
    if (prevIndex.current !== activeIndex && activeIndex >= 0) {
      prevIndex.current = activeIndex;
      if (!reduced) setPulseKey((k) => k + 1);
    }
  }, [activeIndex, reduced]);

  if (!geo.visible) return null;

  return (
    <motion.span
      aria-hidden="true"
      data-testid="fl-dock-indicator"
      data-active-index={geo.index}
      className="fl-dock-indicator"
      initial={false}
      animate={{
        left: `${geo.leftPercent}%`,
        width: `${geo.widthPercent}%`,
      }}
      transition={reduced ? { duration: 0 } : NAV_INDICATOR_SPRING}
    >
      <motion.span
        key={reduced ? "static" : pulseKey}
        className="fl-dock-indicator-well"
        initial={false}
        animate={
          reduced || pulseKey === 0
            ? { scaleX: 1, scaleY: 1 }
            : { scaleX: [1, 1.09, 0.97, 1], scaleY: [1, 0.89, 1.03, 1] }
        }
        transition={reduced ? { duration: 0 } : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <span className="fl-dock-indicator-drop" />
      </motion.span>
    </motion.span>
  );
}
