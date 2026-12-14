import { useSyncExternalStore } from "react";

/**
 * Desktop/tablet sidebar state: expanded (240px) or collapsed to the 88px rail.
 * Saved in localStorage only (no backend, no user-record write).
 * Until the user toggles it, screens 1024-1279px wide start collapsed and
 * 1280px and up start expanded. After a toggle the saved choice wins at every width.
 */
export const NAV_COLLAPSED_KEY = "v8.nav.collapsed";
export const NAV_EXPANDED_MIN_WIDTH = 1280;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function saved(): boolean | null {
  try {
    const v = localStorage.getItem(NAV_COLLAPSED_KEY);
    return v === "1" ? true : v === "0" ? false : null;
  } catch { return null; }
}

/** Width-based starting state, used only when nothing is saved. */
export function defaultCollapsed(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia(`(min-width: ${NAV_EXPANDED_MIN_WIDTH}px)`).matches;
}

export function readNavCollapsed(): boolean { return saved() ?? defaultCollapsed(); }

export function setNavCollapsed(v: boolean) {
  try { localStorage.setItem(NAV_COLLAPSED_KEY, v ? "1" : "0"); } catch { /* private mode: lasts until reload */ }
  notify();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === NAV_COLLAPSED_KEY || e.key === null) cb(); };
  window.addEventListener("storage", onStorage);
  const mq = typeof window.matchMedia === "function" ? window.matchMedia(`(min-width: ${NAV_EXPANDED_MIN_WIDTH}px)`) : null;
  mq?.addEventListener?.("change", cb);
  return () => { listeners.delete(cb); window.removeEventListener("storage", onStorage); mq?.removeEventListener?.("change", cb); };
}

/** [collapsed, setCollapsed]. Re-renders when the user toggles or, if nothing is saved, when the window crosses 1280px. */
export function useNavCollapsed(): [boolean, (v: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, readNavCollapsed, () => false);
  return [collapsed, setNavCollapsed];
}
