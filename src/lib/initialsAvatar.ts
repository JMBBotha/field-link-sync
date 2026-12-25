/** Deterministic hash-coloured initials for people and companies. */

export type AvatarKind = "person" | "company";
export type AvatarStatus = "online" | "active" | "away" | "offline" | "busy";

export type AvatarSwatch = { bg: string; fg: string };

/** Saturated fills with white type. Each pair is ≥ 4.5:1 in both light and dark shells. */
export const AVATAR_PALETTE: AvatarSwatch[] = [
  { bg: "#0F5F8A", fg: "#FFFFFF" },
  { bg: "#0E6B4F", fg: "#FFFFFF" },
  { bg: "#8A3B12", fg: "#FFFFFF" },
  { bg: "#5B3A8C", fg: "#FFFFFF" },
  { bg: "#9B2C4A", fg: "#FFFFFF" },
  { bg: "#1F4E79", fg: "#FFFFFF" },
  { bg: "#3F6212", fg: "#FFFFFF" },
  { bg: "#9A3412", fg: "#FFFFFF" },
  { bg: "#155E75", fg: "#FFFFFF" },
  { bg: "#6B21A8", fg: "#FFFFFF" },
  { bg: "#9F1239", fg: "#FFFFFF" },
  { bg: "#1E3A5F", fg: "#FFFFFF" },
];

export const STATUS_DOT: Record<AvatarStatus, string> = {
  online: "#22A06B",
  active: "#22A06B",
  away: "#F5C400",
  offline: "#94A3B8",
  busy: "#E5484D",
};

export function initialsFromName(name?: string | null): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

/** djb2 — stable across reloads, independent of locale. */
export function hashName(name?: string | null): number {
  const s = (name || "").trim().toLowerCase() || "?";
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

export function avatarSwatch(name?: string | null): AvatarSwatch {
  return AVATAR_PALETTE[hashName(name) % AVATAR_PALETTE.length]!;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const n = hex.replace("#", "");
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Status dot is ~1/4 of the avatar, never smaller than 8px. */
export function statusDotSize(avatarPx: number): number {
  return Math.max(8, Math.round(avatarPx / 4));
}
