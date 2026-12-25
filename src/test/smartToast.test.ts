import { describe, expect, it } from "vitest";
import { TOAST_BREAKPOINT, TOAST_MS, TOAST_VISIBLE, isPersistentToast, toastDuration, toastPosition } from "@/lib/smartToast";

describe("smart toast defaults", () => {
  it("places desktop toasts bottom-right and phone toasts top-center", () => {
    expect(TOAST_BREAKPOINT).toBe(768);
    expect(toastPosition(1280)).toBe("bottom-right");
    expect(toastPosition(768)).toBe("bottom-right");
    expect(toastPosition(767)).toBe("top-center");
    expect(toastPosition(390)).toBe("top-center");
  });

  it("uses 4s for info/success, 7s for warnings, and persists errors", () => {
    expect(toastDuration("info")).toBe(4000);
    expect(toastDuration("success")).toBe(4000);
    expect(toastDuration("warning")).toBe(7000);
    expect(toastDuration("error")).toBe(Number.POSITIVE_INFINITY);
    expect(isPersistentToast("error")).toBe(true);
    expect(isPersistentToast("success")).toBe(false);
    expect(TOAST_MS.default).toBe(4000);
  });

  it("stacks at most three toasts", () => {
    expect(TOAST_VISIBLE).toBe(3);
  });
});
