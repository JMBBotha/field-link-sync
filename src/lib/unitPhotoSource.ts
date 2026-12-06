/**
 * Admin > Unit content: where a photo came from, and the "Find photos" batch summary.
 * classifyPhotoSource mirrors supabase/functions/_shared/unitPhotoFinder.ts (edge copy);
 * src/test/unitPhotoFinder.test.ts checks the two agree.
 */

export type PhotoSourceKind = "manufacturer" | "dealer";

const MANUFACTURER_HOSTS = [
  "images.samsung.com", "samsung.com", "mideaaircon.co.za", "midea.com", "livanceair.co.za", "livance.co.za", "livance.com",
  "fourwaysairconditioning.co.za", "fourwaysaircon.co.za", "fourwaysgroup.co.za", "fourways.co.za", "daikin.co.za", "daikin.com",
  "daikinmea.com", "allianceair.co.za", "mitsubishielectric.co.za", "mitsubishielectric.com", "lg.com", "gree.com", "hisense.com",
  "carrier.com", "panasonic.com", "toshiba-aircon.co.za",
  "samsung-climatesolutions.com", "mideasouthafrica.com", "allianceafrica.co.za", "livecomfee.co.za", "sirair.co.za", "comfee.com",
];

export function photoHost(url?: string | null): string {
  try {
    return new URL(String(url || "")).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function classifyPhotoSource(url?: string | null): PhotoSourceKind {
  const host = photoHost(url);
  return MANUFACTURER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? "manufacturer" : "dealer";
}

/** Short line for the review screen: "Manufacturer · samsung.com". Empty when there is no source page. */
export function photoSourceLabel(url?: string | null): string {
  const host = photoHost(url);
  if (!host) return "";
  return `${classifyPhotoSource(url) === "manufacturer" ? "Manufacturer" : "Dealer"} · ${host}`;
}

/** True when the photo is a file in our own product-media bucket (safe for client cards). */
export function isOwnPhoto(url: string | null | undefined): boolean {
  return /\/storage\/v1\/object\/public\/product-media\//.test(String(url || ""));
}

/** A photo that only links to another website. Needs saving to our storage before it is used on client cards. */
export function isLinkedPhoto(url: string | null | undefined): boolean {
  const u = String(url || "").trim();
  return u.length > 0 && !isOwnPhoto(u) && !u.startsWith("/product-media/");
}

export interface FindUnitPhotoResult {
  model_key: string;
  status: string;
  reason?: string | null;
  source_kind?: PhotoSourceKind | null;
  source_page?: string | null;
}

export function summariseFindPhotos(results: FindUnitPhotoResult[]): string {
  const found = results.filter((r) => r.status === "found" || r.status === "rehosted").length;
  const none = results.filter((r) => r.status === "not_found").length;
  const failed = results.filter((r) => r.status === "error").length;
  if (!results.length) return "No units need a photo.";
  const parts = [found ? `Found ${found} photo${found === 1 ? "" : "s"}. They are under To approve with the source shown` : "No photos found"];
  if (none) parts.push(`${none} had no page naming the exact model, add those by hand`);
  if (failed) parts.push(`${failed} failed, try again`);
  return `${parts.join(". ")}.`;
}
