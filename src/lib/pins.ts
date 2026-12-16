/**
 * Pinned jobs and clients (design 03, 16 Dec 2026). Saved in this browser only (localStorage), as ids.
 * No client names, addresses or phone numbers are ever stored: labels are looked up from data already on screen.
 */
export type PinKind = "job" | "client";
export interface Pin { kind: PinKind; id: string }

export const PINS_KEY = "fls.pins.v1";
export const PINS_EVENT = "fls-pins-changed";
export const MAX_PINS = 8;

type Store = Pick<Storage, "getItem" | "setItem">;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function storage(): Store | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** Reads pins, dropping anything that is not a plain {kind, id} pair. */
export function readPins(s: Store | null = storage()): Pin[] {
  if (!s) return [];
  try {
    const raw = JSON.parse(s.getItem(PINS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    const out: Pin[] = [];
    for (const p of raw) {
      if (p && (p.kind === "job" || p.kind === "client") && typeof p.id === "string" && ID.test(p.id) && !out.some((o) => o.kind === p.kind && o.id === p.id)) out.push({ kind: p.kind, id: p.id });
    }
    return out.slice(0, MAX_PINS);
  } catch { return []; }
}

export function isPinned(pins: Pin[], kind: PinKind, id: string): boolean {
  return pins.some((p) => p.kind === kind && p.id === id);
}

/** Pure toggle: newest first, at most MAX_PINS. */
export function togglePin(pins: Pin[], kind: PinKind, id: string): Pin[] {
  if (!ID.test(id)) return pins;
  if (isPinned(pins, kind, id)) return pins.filter((p) => !(p.kind === kind && p.id === id));
  return [{ kind, id }, ...pins].slice(0, MAX_PINS);
}

export function writePins(pins: Pin[], s: Store | null = storage()): void {
  if (!s) return;
  try { s.setItem(PINS_KEY, JSON.stringify(pins.map((p) => ({ kind: p.kind, id: p.id })))); } catch { /* private mode */ }
  try { window.dispatchEvent(new Event(PINS_EVENT)); } catch { /* no window in tests */ }
}

export function pinHref(p: Pin): string {
  return p.kind === "job" ? `/admin/jobs/${p.id}` : `/admin/customers/${p.id}`;
}
