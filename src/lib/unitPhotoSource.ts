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
  confidence?: PhotoConfidence | null;
  approved?: boolean;
}

export function summariseFindPhotos(results: FindUnitPhotoResult[]): string {
  const found = results.filter((r) => r.status === "found" || r.status === "rehosted").length;
  const none = results.filter((r) => r.status === "not_found").length;
  const cutFailed = results.filter((r) => r.status === "cutout_failed").length;
  const failed = results.filter((r) => r.status === "error").length;
  if (!results.length) return "No units need a photo.";
  const parts = [found ? `Found ${found} photo${found === 1 ? "" : "s"}, cut out and added to the quote cards` : "No new photos found"];
  if (none) parts.push(`${none} had no page to take a photo from, it will try again when quoted`);
  if (cutFailed) parts.push(`${cutFailed} had a photo that could not be cut out cleanly, kept under To approve and tried again later`);
  if (failed) parts.push(`${failed} failed, try again`);
  return `${parts.join(". ")}.`;
}

/** Internal flag only: "exact" = the source page names the exact model code, "not_sure" = same series or near match. Never shown to clients. */
export type PhotoConfidence = "exact" | "not_sure";

/** A not-sure photo is searched again at most this often, and only when the unit is used on a quote. */
export const RECHECK_DAYS = 30;
/** A unit with no usable photo is tried again after this many hours. */
export const RETRY_HOURS = 24;

export interface PhotoRowState {
  image_url?: string | null;
  image_status?: string | null;
  photo_origin?: string | null;
  photo_confidence?: string | null;
  last_checked_at?: string | null;
}

/**
 * Should the app ask the server for a photo lookup now? Mirrors isDueForCheck in
 * supabase/functions/_shared/unitPhotoFinder.ts (the server decides again). A unit with no row yet counts as due.
 * Photos uploaded or approved by hand, and exact photos, are never looked up again. `force` (the admin Find photos button) skips the waiting time only.
 */
export function isPhotoLookupDue(row: PhotoRowState | null | undefined, now: Date = new Date(), force = false): boolean {
  if (!row) return true;
  const last = row.last_checked_at ? new Date(row.last_checked_at).getTime() : 0;
  const ageH = (now.getTime() - last) / 3_600_000;
  const ready = !!String(row.image_url || "").trim() && row.image_status === "ready";
  if (ready) return row.photo_origin === "auto" && row.photo_confidence === "not_sure" && (force || !last || ageH >= RECHECK_DAYS * 24);
  if (row.photo_origin === "manual" && String(row.image_url || "").trim()) return false;
  return force || !last || ageH >= RETRY_HOURS;
}
