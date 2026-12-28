import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@/components/shared/LiquidGlassFilters";

/** Returns true when a dashboard KPI / target / progress value reaches or beats 100%. */
export function isTargetHit(percent: number): boolean {
  return Number.isFinite(percent) && percent >= 100;
}

/** Pure staggered entrance delay (ms), capped so long lists never feel sluggish. */
export function getStaggerDelayMs(index: number, stepMs = 40, maxMs = 280): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.round(index * stepMs), maxMs);
}

export interface FlipBox {
  left: number;
  top: number;
}

export interface FlipDelta {
  dx: number;
  dy: number;
}

/**
 * Pure FLIP delta calculator: given previous and next bounding-box maps keyed by item id,
 * returns the inverted translation needed so each moved item glides smoothly from its old spot.
 */
export function computeFlipDeltas(
  prev: ReadonlyMap<string, FlipBox>,
  next: ReadonlyMap<string, FlipBox>,
  thresholdPx = 0.5,
): Map<string, FlipDelta> {
  const deltas = new Map<string, FlipDelta>();
  next.forEach((n, id) => {
    const p = prev.get(id);
    if (!p) return;
    const dx = p.left - n.left;
    const dy = p.top - n.top;
    if (Math.abs(dx) > thresholdPx || Math.abs(dy) > thresholdPx) {
      deltas.set(id, { dx, dy });
    }
  });
  return deltas;
}

/**
 * Lightweight FLIP layout-glide hook for pipeline boards and filtered/sorted lists.
 * Tag each movable child with `data-flip-id={id}` and pass the ordered `keys` array.
 * Automatically becomes a no-op under `prefers-reduced-motion: reduce`.
 */
export function useFlipList<T extends HTMLElement = HTMLDivElement>(
  keys: readonly string[],
  enabled = true,
) {
  const ref = useRef<T | null>(null);
  const prevBoxes = useRef<Map<string, FlipBox>>(new Map());
  const signature = keys.join("|");

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;

    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-flip-id]"));
    const nextBoxes = new Map<string, FlipBox>();
    for (const el of nodes) {
      const id = el.dataset.flipId;
      if (!id) continue;
      const r = el.getBoundingClientRect();
      nextBoxes.set(id, { left: r.left, top: r.top });
    }

    if (enabled && !prefersReducedMotion() && prevBoxes.current.size > 0) {
      const deltas = computeFlipDeltas(prevBoxes.current, nextBoxes);
      const animated: HTMLElement[] = [];

      for (const el of nodes) {
        const id = el.dataset.flipId;
        if (!id) continue;
        const d = deltas.get(id);
        if (!d) continue;
        el.style.transition = "none";
        el.style.transform = `translate3d(${d.dx}px, ${d.dy}px, 0)`;
        animated.push(el);
      }

      if (animated.length > 0) {
        // Force a single reflow so the inverted transform commits before transitioning to identity.
        void root.offsetHeight;
        requestAnimationFrame(() => {
          for (const el of animated) {
            el.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";
            el.style.transform = "translate3d(0, 0, 0)";
            const clear = () => {
              el.style.transition = "";
              el.style.transform = "";
              el.removeEventListener("transitionend", clear);
            };
            el.addEventListener("transitionend", clear);
          }
        });
      }
    }

    prevBoxes.current = nextBoxes;
  }, [signature, enabled]);

  return ref;
}
