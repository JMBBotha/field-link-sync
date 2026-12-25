import { describe, expect, it } from "vitest";
import {
  AVATAR_PALETTE,
  avatarSwatch,
  contrastRatio,
  hashName,
  initialsFromName,
  statusDotSize,
} from "@/lib/initialsAvatar";

describe("hash-coloured initials avatars", () => {
  it("takes the first letter of the first two words", () => {
    expect(initialsFromName("Johan Botha")).toBe("JB");
    expect(initialsFromName("  Thabo  ")).toBe("T");
    expect(initialsFromName("")).toBe("?");
    expect(initialsFromName(null)).toBe("?");
  });

  it("is deterministic for the same name and spreads across the palette", () => {
    expect(hashName("Johan Botha")).toBe(hashName("johan botha"));
    expect(avatarSwatch("Johan Botha")).toEqual(avatarSwatch("Johan Botha"));
    const colours = new Set(["Johan Botha", "Ann Naidoo", "Sipho Dlamini", "Field Lynk", "Massair"].map((n) => avatarSwatch(n).bg));
    expect(colours.size).toBeGreaterThan(1);
  });

  it("keeps every palette pair at WCAG AA contrast", () => {
    for (const swatch of AVATAR_PALETTE) {
      expect(contrastRatio(swatch.bg, swatch.fg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("sizes the status dot to about a quarter of the avatar", () => {
    expect(statusDotSize(32)).toBe(8);
    expect(statusDotSize(44)).toBe(11);
    expect(statusDotSize(20)).toBe(8);
  });
});
