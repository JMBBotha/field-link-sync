/** Shared toast defaults: placement, stack, and per-kind duration. */

export const TOAST_BREAKPOINT = 768;
export const TOAST_VISIBLE = 3;

export const TOAST_MS = {
  info: 4000,
  success: 4000,
  warning: 7000,
  error: Number.POSITIVE_INFINITY,
  default: 4000,
} as const;

export type ToastKind = keyof typeof TOAST_MS;
export type ToastPlace = "top-center" | "bottom-right";

export function toastPosition(width: number = typeof window === "undefined" ? 1024 : window.innerWidth): ToastPlace {
  return width < TOAST_BREAKPOINT ? "top-center" : "bottom-right";
}

export function toastDuration(kind: ToastKind = "default"): number {
  return TOAST_MS[kind] ?? TOAST_MS.default;
}

export function isPersistentToast(kind: ToastKind): boolean {
  return !Number.isFinite(toastDuration(kind));
}
