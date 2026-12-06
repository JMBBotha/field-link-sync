import { candidateMentionsModel, PREFERRED_HOSTS } from "./productImageSearch.ts";
import { normalizeModelCode } from "./modelCode.ts";

/**
 * Pure rules for "Find photos" on Admin > Unit content (find-unit-photo edge function).
 * No network and no Deno APIs here, so vitest can import this file.
 *
 * Safety rules these helpers enforce:
 * - A photo is only taken from a page that names the EXACT model code (pageNamesModel).
 * - The page is where the photo is read from; the caller stores the file in our own bucket.
 * - Nothing here decides approval. Results always land as drafts that staff approve.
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
