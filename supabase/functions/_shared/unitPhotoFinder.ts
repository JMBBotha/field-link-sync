import { candidateMentionsModel, PREFERRED_HOSTS } from "./productImageSearch.ts";
import { normalizeModelCode } from "./modelCode.ts";

/**
 * Pure rules for the unit photo finder (find-unit-photo edge function).
 * No network and no Deno APIs here, so vitest can import this file.
 *
 * Rules these helpers enforce:
 * - "exact" confidence = the page names the exact model code (pageNamesModel). Anything else (same series, family or
 *   near match) is "not_sure". The flag is INTERNAL: it only decides when to look again. It is never shown to clients.
 * - A photo that staff uploaded or approved by hand (photo_origin 'manual', or any older row without an origin) is never replaced.
 * - A "not_sure" photo is looked at again when the unit is used on a quote, at most once every RECHECK_DAYS days.
 */

export type PhotoSourceKind = "manufacturer" | "dealer";

/** Brand and importer sites that count as "manufacturer" in the review screen. Everything else is a dealer. */
const MANUFACTURER_HOSTS = [
  ...PREFERRED_HOSTS,
  "samsung-climatesolutions.com",
  "mideasouthafrica.com",
  "allianceafrica.co.za",
  "livecomfee.co.za",
  "sirair.co.za",
  "comfee.com",
];

const BLOCKED_HOST_BITS = ["pinterest.", "facebook.", "instagram.", "tiktok.", "youtube.", "aliexpress.", "amazon.", "ebay.", "wikipedia."];

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function classifyPhotoSource(url: string): PhotoSourceKind {
  const host = hostOf(url);
  return MANUFACTURER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? "manufacturer" : "dealer";
}

/** https only, no private or local addresses, no social or marketplace sites. */
export function isFetchablePublicUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")) return false;
  if (BLOCKED_HOST_BITS.some((bit) => host.includes(bit))) return false;
  return true;
}

function flat(value: string): string {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function visibleText(html: string): string {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** True when the page's own text or title carries this exact model code (slashes, dashes and spaces ignored). */
export function pageNamesModel(html: string, modelCode: string): boolean {
  const title = (String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  return candidateMentionsModel(`${title} ${visibleText(html)}`, modelCode);
}

const GENERIC_IMAGE = /(logo|icon|favicon|sprite|placeholder|banner|payment|badge|flag|avatar|og-image|loading|spinner|\.svg(\?|$)|\.gif(\?|$)|thumb[_-]?\d|-100x100|-150x150|waitlist|labor-day|remote|manual|brochure)/i;

export function isGenericImageUrl(url: string): boolean {
  return GENERIC_IMAGE.test(url);
}

function decode(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
}

export function absoluteUrl(raw: string, pageUrl: string): string | null {
  const v = decode(String(raw || "").trim());
  if (!v || v.startsWith("data:")) return null;
  try {
    return new URL(v.startsWith("//") ? `https:${v}` : v, pageUrl).toString();
  } catch {
    return null;
  }
}

export interface PagePhoto {
  url: string;
  score: number;
  reason: string;
}

/** Samsung's image server returns a transparent PNG with the PNG preset. */
export function samsungPngUrl(url: string): string {
  return /images\.samsung\.com\/is\/image\//i.test(url) ? `${url.split("?")[0]}?$1164_776_PNG$` : url;
}

/**
 * Photo candidates on one page that already passed pageNamesModel, best first.
 * 100: Samsung gallery file whose path carries this model code.
 *  80: any image whose file name carries this model code.
 *  70: the shop's first product gallery image.
 *  60: og:image / JSON-LD product image.
 */
export function extractPagePhotos(html: string, pageUrl: string, modelCode: string): PagePhoto[] {
  const key = flat(normalizeModelCode(modelCode) || modelCode);
  const dashKey = String(normalizeModelCode(modelCode) || modelCode).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const body = decode(String(html || ""));
  const found = new Map<string, PagePhoto>();
  const add = (raw: string, score: number, reason: string) => {
    const abs = absoluteUrl(raw, pageUrl);
    if (!abs || !isFetchablePublicUrl(abs) || !/\.(png|jpe?g|webp)(\?|$)/i.test(abs) && !/images\.samsung\.com\/is\/image\//i.test(abs) && !/dynamicmedia\/deliver/i.test(abs)) return;
    if (isGenericImageUrl(abs)) return;
    const final = samsungPngUrl(abs);
    const base = final.split("?")[0];
    const prev = found.get(base);
    if (!prev || prev.score < score) found.set(base, { url: final, score, reason });
  };

  for (const m of body.matchAll(/(?:https?:)?\/\/images\.samsung\.com\/is\/image\/samsung\/p6pim\/[^"'\s<>)\\]+/g)) {
    const u = m[0];
    if (u.toLowerCase().includes(`/${dashKey}/gallery/`) && !/-thumb-/i.test(u)) add(u, 100, "samsung gallery");
  }
  for (const m of body.matchAll(/(?:https?:)?\/\/[^"'\s<>)\\]+\.(?:png|jpe?g|webp)(?:\?[^"'\s<>)\\]*)?/gi)) {
    if (flat(m[0].split("?")[0]).includes(key)) add(m[0], 80, "file name has model code");
  }
  const gallery = [...body.matchAll(/data-large_image="([^"]+)"/gi)].map((m) => m[1]);
  if (gallery[0]) add(gallery[0], 70, "shop gallery, first image");
  for (const m of body.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/gi)) {
    const content = m[0].match(/content=["']([^"']+)["']/i)?.[1];
    if (content) add(content, 60, "page image");
  }
  for (const m of body.matchAll(/"image"\s*:\s*(?:\[\s*)?"([^"]+)"/g)) add(m[1], 60, "page image");

  return [...found.values()].sort((a, b) => b.score - a.score);
}

/** Bytes look like a real picture of a sensible size (not an HTML error page or a 1px tracker). */
export function sniffImage(bytes: Uint8Array): { mime: "image/png" | "image/jpeg" | "image/webp"; alpha: boolean } | null {
  if (bytes.length < 5000) return null;
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.every((v, i) => bytes[i] === v)) return { mime: "image/png", alpha: bytes.length > 25 && (bytes[25] === 6 || bytes[25] === 4) };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { mime: "image/jpeg", alpha: false };
  const riff = String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  if (riff) return { mime: "image/webp", alpha: false };
  return null;
}

export function photoStoragePath(modelKey: string, mime: string, alpha: boolean): string {
  const slug = String(modelKey).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return `${alpha ? "cutouts" : "photos"}/${slug}.${ext}`;
}

/** True when the URL is a file in our own product-media bucket. */
export function isOwnPhotoUrl(url: string | null | undefined, supabaseUrl: string): boolean {
  const u = String(url || "");
  if (!u || !supabaseUrl) return false;
  return u.startsWith(`${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/product-media/`);
}

export function sourceNote(kind: PhotoSourceKind, pageUrl: string, imageUrl: string, today: string): string {
  return `[Photo auto-found ${today}, ${kind}: ${hostOf(pageUrl)}] Page: ${pageUrl} | Image: ${imageUrl}`;
}

/** Keep the existing notes and add the source line once. */
export function appendNote(existing: string | null | undefined, line: string): string {
  const base = String(existing || "").trim();
  return base ? `${base}\n${line}` : line;
}

/** Candidate product pages for a unit: its own saved pages first, never the support page. Search results come after. */
export function candidatePages(row: { product_url?: string | null }, searched: string[] = []): string[] {
  const out: string[] = [];
  for (const u of [row.product_url, ...searched]) {
    const url = String(u || "").trim();
    if (!url || !isFetchablePublicUrl(url) || /\.pdf(\?|$)/i.test(url) || out.includes(url)) continue;
    out.push(url);
  }
  return out.slice(0, 6);
}


export type PhotoConfidence = "exact" | "not_sure";
export type PhotoOrigin = "auto" | "manual";

/** A "not sure" photo is searched again at most this often, and only when the unit is used on a quote. */
export const RECHECK_DAYS = 30;
/** A unit with no usable photo (nothing found, or the cut-out failed) is tried again after this many hours. */
export const RETRY_HOURS = 24;

export interface PhotoRowState {
  image_url?: string | null;
  image_status?: string | null;
  photo_origin?: string | null;
  photo_confidence?: string | null;
  photo_source_kind?: string | null;
  last_checked_at?: string | null;
}

/** A finished photo that client cards can use. */
export function hasReadyPhoto(row: PhotoRowState): boolean {
  return !!String(row.image_url || "").trim() && row.image_status === "ready";
}

/** Same stem for the same series, e.g. "AC160BE4EH/AF" -> "AC160", "AJ040TXJ2KH/EA" -> "AJ040". Null when the code is too short to be a series. */
export function familyStem(code: string): string | null {
  const c = String(normalizeModelCode(code) || code || "").toUpperCase();
  const m = c.match(/^[A-Z]{2,6}\d{2,3}/);
  if (m) return m[0];
  const flatCode = flat(c);
  return flatCode.length >= 7 ? flatCode.slice(0, 5) : null;
}

/** True when the page text carries the unit's series stem (near match). */
export function pageNamesFamily(html: string, modelCode: string): boolean {
  const stem = familyStem(modelCode);
  if (!stem || flat(stem).length < 4) return false;
  const title = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  return flat(`${title} ${visibleText(html)}`).includes(flat(stem));
}

/** Should a lookup run now for this unit? `force` is the admin "Find photos" button, which ignores the waiting time. */
export function isDueForCheck(row: PhotoRowState, now: Date, force = false): boolean {
  const last = row.last_checked_at ? new Date(row.last_checked_at).getTime() : 0;
  const ageH = (now.getTime() - last) / 3_600_000;
  if (hasReadyPhoto(row)) {
    if (row.photo_origin !== "auto") return false; // uploaded or approved by hand, or an older row: never touched
    if (row.photo_confidence !== "not_sure") return false;
    return force || !last || ageH >= RECHECK_DAYS * 24;
  }
  if (row.photo_origin === "manual" && String(row.image_url || "").trim()) return false;
  return force || !last || ageH >= RETRY_HOURS;
}

/** May a found photo take the place of what the unit has now? Never over a manual or an exact photo. */
export function shouldReplacePhoto(row: PhotoRowState, cand: { confidence: PhotoConfidence; kind: PhotoSourceKind }): boolean {
  if (!hasReadyPhoto(row)) return !(row.photo_origin === "manual" && String(row.image_url || "").trim());
  if (row.photo_origin !== "auto" || row.photo_confidence !== "not_sure") return false;
  if (cand.confidence === "exact") return true;
  return cand.kind === "manufacturer" && row.photo_source_kind !== "manufacturer";
}

/** Storage path of a finished cut-out (always a transparent PNG). */
export function cutoutStoragePath(modelKey: string): string {
  return photoStoragePath(modelKey, "image/png", true);
}
