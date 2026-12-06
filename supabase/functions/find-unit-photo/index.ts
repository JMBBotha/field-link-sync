import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireUser } from "../_shared/auth.ts";
import { normalizeModelCode } from "../_shared/modelCode.ts";
import { outboundProductText } from "../_shared/productImageSearch.ts";
import {
  appendNote,
  candidatePages,
  classifyPhotoSource,
  cutoutStoragePath,
  extractPagePhotos,
  hostOf,
  isDueForCheck,
  isFetchablePublicUrl,
  isOwnPhotoUrl,
  pageNamesFamily,
  pageNamesModel,
  photoStoragePath,
  shouldReplacePhoto,
  sniffImage,
  sourceNote,
  type PhotoConfidence,
  type PhotoSourceKind,
} from "../_shared/unitPhotoFinder.ts";
import { cutOutPhoto } from "../_shared/unitPhotoCutout.ts";

/**
 * Finds, cuts out and attaches one product photo per unit.
 *
 * Actions
 * - auto:   any signed-in user (a quote is being worked on). Skips units that do not need a lookup (manual or exact photo,
 *           or looked at recently). Runs in the background and never blocks a quote.
 * - find:   platform owners, the "Find photos" button. Same as auto but ignores the waiting time.
 * - rehost: platform owners, the Approve button on a photo that only links to another website: cut out and copy it into our storage.
 *
 * What a lookup does
 * 1. Looks for a product PAGE that names the exact model code (confidence "exact"). If there is none, it takes a page for
 *    the same series (confidence "not_sure"). The confidence flag is internal and decides only when to look again.
 * 2. Takes the photo from the page, cuts the background out (transparent PNG, trimmed, even padding) and saves it in our
 *    product-media bucket. A photo whose cut-out fails is kept as "not sure" and is NOT shown to clients; it is tried again later.
 * 3. Approves the unit so the photo shows on quotes straight away.
 *
 * Never replaces a photo staff uploaded or approved (photo_origin 'manual' or an older row), or an exact photo.
 * A "not sure" photo is replaced only by an exact photo or by a manufacturer photo instead of a dealer one.
 * Never touches prices, quotes or invoices.
 *
 * Secrets: XAI_API_KEY (existing) for the page search; without it only the unit's saved product page is used.
 * POPIA: the web search receives brand and model code only (outboundProductText).
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const BUCKET = "product-media";
const MAX_UNITS = 3;
const MAX_IMAGE_BYTES = 8_000_000;

// deno-lint-ignore no-explicit-any
type Db = any;

const SEARCH_PROMPT = `You find web pages (not pictures) that show one exact air conditioner model.
Prefer the manufacturer's own South African page (for example samsung.com/za, midea.com/za), then other samsung.com / midea.com country pages for the same code, then South African dealers.
The page must name THIS exact model code. Do not return a sibling model, a different capacity, a category page or a PDF.
Reply with JSON only: {"pages":[{"url":"https page url"}]} with at most 5 pages. If none, reply {"pages":[]}.`;

const NEAR_PROMPT = `You find web pages (not pictures) for the CLOSEST available air conditioner to a model code that has no page of its own.
Return pages for a sibling in the same series and the same kind of unit (for example the same cassette or wall-unit family, a neighbouring capacity or a neighbouring suffix), with a clear product photo.
Prefer the manufacturer's own South African page, then South African dealers. No category pages and no PDFs.
Reply with JSON only: {"pages":[{"url":"https page url"}]} with at most 5 pages. If none, reply {"pages":[]}.`;

async function searchPages(apiKey: string, text: string, prompt = SEARCH_PROMPT): Promise<string[]> {
  try {
    const res = await fetch("https://api.x.ai/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({ model: "grok-4", input: [{ role: "system", content: prompt }, { role: "user", content: text }], tools: [{ type: "web_search" }] }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const reply = String(data.output_text ?? data.output?.flatMap((i: { content?: { type?: string; text?: string }[] }) => i.content ?? []).find((c: { type?: string }) => c.type === "output_text")?.text ?? "");
    const raw = reply.replace(/```json|```/g, "");
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    return (Array.isArray(parsed?.pages) ? parsed.pages : []).map((p: { url?: string }) => String(p?.url || ""));
  } catch {
    return [];
  }
}

async function fetchPage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && !type.includes("html")) return null;
    return (await res.text()).slice(0, 3_000_000);
  } catch {
    return null;
  }
}

async function downloadPhoto(url: string): Promise<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" | "image/webp"; alpha: boolean } | null> {
  if (!isFetchablePublicUrl(url)) return null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "image/png,image/jpeg,image/webp,*/*" }, redirect: "follow", signal: AbortSignal.timeout(25000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return null;
    const sniffed = sniffImage(bytes);
    return sniffed ? { bytes, ...sniffed } : null;
  } catch {
    return null;
  }
}

async function putFile(db: Db, path: string, bytes: Uint8Array, contentType: string, supabaseUrl: string) {
  const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (up.error) throw new Error(up.error.message);
  return { path, url: `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${BUCKET}/${path}` };
}

interface Found {
  confidence: PhotoConfidence;
  kind: PhotoSourceKind;
  page: string;
  imageUrl: string;
  stored: { path: string; url: string };
  /** true: transparent cut-out ready for client cards. false: original kept because the cut-out failed. */
  cut: boolean;
  cutReason?: string;
}

/** Tries the photos of one page until one can be cut out. Returns the first original too, in case none can. */
async function photosFromPage(db: Db, key: string, html: string, page: string, supabaseUrl: string, confidence: PhotoConfidence, firstOriginal: { current: Found | null }): Promise<Found | null> {
  const kind = classifyPhotoSource(page);
  for (const cand of extractPagePhotos(html, page, key).slice(0, 3)) {
    const photo = await downloadPhoto(cand.url);
    if (!photo) continue;
    const cut = photo.mime === "image/webp" ? ({ ok: false, reason: "image_not_decodable" } as const) : await cutOutPhoto(photo.bytes);
    if (cut.ok) {
      const stored = await putFile(db, cutoutStoragePath(key), cut.png, "image/png", supabaseUrl);
      return { confidence, kind, page, imageUrl: cand.url, stored, cut: true };
    }
    if (!firstOriginal.current) {
      const stored = await putFile(db, photoStoragePath(key, photo.mime, photo.alpha), photo.bytes, photo.mime, supabaseUrl);
      firstOriginal.current = { confidence: "not_sure", kind, page, imageUrl: cand.url, stored, cut: false, cutReason: cut.reason };
    }
  }
  return null;
}

async function findPhoto(db: Db, row: { model_key: string; brand?: string | null; product_url?: string | null }, xaiKey: string, supabaseUrl: string, tried: string[]): Promise<Found | null> {
  const key = row.model_key;
  const original = { current: null as Found | null };
  const seen = new Set<string>();
  const text = outboundProductText(row.brand, key);

  // 1. Pages that name the exact model code.
  const exactPages = candidatePages(row, xaiKey ? await searchPages(xaiKey, text) : []);
  for (const page of exactPages) {
    seen.add(page);
    const html = await fetchPage(page);
    if (!html) { tried.push(`${hostOf(page)}: page did not load`); continue; }
    if (!pageNamesModel(html, key)) { tried.push(`${hostOf(page)}: page does not name ${key}`); continue; }
    const hit = await photosFromPage(db, key, html, page, supabaseUrl, "exact", original);
    if (hit) return hit;
    tried.push(`${hostOf(page)}: names the model but no photo could be cut out`);
  }

  // 2. Near match: same series. Marked "not sure" so it is looked at again later.
  if (xaiKey) {
    for (const page of candidatePages({}, await searchPages(xaiKey, text, NEAR_PROMPT))) {
      if (seen.has(page)) continue;
      const html = await fetchPage(page);
      if (!html) continue;
      if (!pageNamesFamily(html, key)) { tried.push(`${hostOf(page)}: page is not the same series`); continue; }
      const hit = await photosFromPage(db, key, html, page, supabaseUrl, "not_sure", original);
      if (hit) return hit;
    }
  }
  return original.current;
}

const ROW_FIELDS = "model_key, model_code, brand, status, display_name, image_url, image_status, image_path, product_url, notes, photo_origin, photo_confidence, photo_source_kind, last_checked_at";

async function lookupOne(db: Db, key: string, xaiKey: string, supabaseUrl: string, force: boolean) {
  const { data: row } = await db.from("product_media").select(ROW_FIELDS).eq("model_key", key).maybeSingle();
  if (!row) return { model_key: key, status: "not_found", reason: "no_unit_row" };
  const now = new Date();
  if (!isDueForCheck(row, now, force)) return { model_key: key, status: "skipped", reason: "not_due" };

  const tried: string[] = [];
  const found = await findPhoto(db, row, xaiKey, supabaseUrl, tried);
  const stamp = now.toISOString();
  if (!found) {
    await db.from("product_media").update({ last_checked_at: stamp }).eq("model_key", key);
    return { model_key: key, status: "not_found", reason: "no_page_found", tried };
  }
  if (found.cut && !shouldReplacePhoto(row, found)) {
    await db.from("product_media").update({ last_checked_at: stamp }).eq("model_key", key);
    return { model_key: key, status: "skipped", reason: "current_photo_is_as_good" };
  }
  const note = appendNote(row.notes, sourceNote(found.kind, found.page, found.imageUrl, stamp.slice(0, 10)) + (found.confidence === "not_sure" ? " | near match" : ""));
  const common = {
    image_url: found.stored.url,
    image_path: found.stored.path,
    image_source_url: found.page,
    fetch_error: null,
    fetched_at: stamp,
    notes: note,
    photo_confidence: found.confidence,
    photo_origin: "auto",
    photo_source_kind: found.kind,
    last_checked_at: stamp,
  };
  if (!found.cut) {
    // The cut-out failed: keep the photo, not shown to clients, and try again later.
    if (hasReady(row)) {
      await db.from("product_media").update({ last_checked_at: stamp }).eq("model_key", key);
      return { model_key: key, status: "not_found", reason: found.cutReason || "cutout_failed", tried };
    }
    const { error } = await db.from("product_media").update({ ...common, image_status: "needs_cutout", photo_confidence: "not_sure", needs_review: true }).eq("model_key", key);
    if (error) throw new Error(error.message);
    return { model_key: key, status: "cutout_failed", reason: found.cutReason || "cutout_failed", source_kind: found.kind, source_page: found.page };
  }
  // Cut out: attach it and approve so it shows on quotes straight away (needs the unit to have its content).
  const approve = row.status === "approved" || !!String(row.display_name || "").trim();
  const patch: Record<string, unknown> = { ...common, image_status: "ready", needs_review: false };
  if (approve && row.status !== "approved") Object.assign(patch, { status: "approved", approved_at: stamp });
  const { error } = await db.from("product_media").update(patch).eq("model_key", key);
  if (error) throw new Error(error.message);
  return { model_key: key, status: "found", confidence: found.confidence, source_kind: found.kind, source_page: found.page, image_url: found.stored.url, approved: approve };
}

function hasReady(row: { image_url?: string | null; image_status?: string | null }): boolean {
  return !!row.image_url && row.image_status === "ready";
}

async function rehostOne(db: Db, key: string, supabaseUrl: string) {
  const { data: row } = await db.from("product_media").select("model_key, image_url, image_status").eq("model_key", key).maybeSingle();
  if (!row?.image_url) return { model_key: key, status: "not_found", reason: "no_photo" };
  if (isOwnPhotoUrl(row.image_url, supabaseUrl) && row.image_status === "ready") return { model_key: key, status: "skipped", reason: "already_in_our_storage", image_url: row.image_url };
  const photo = await downloadPhoto(row.image_url);
  if (!photo) return { model_key: key, status: "error", reason: "linked_photo_not_downloadable" };
  const cut = photo.mime === "image/webp" ? ({ ok: false, reason: "image_not_decodable" } as const) : await cutOutPhoto(photo.bytes);
  if (!cut.ok) return { model_key: key, status: "error", reason: `cutout_failed:${cut.reason}` };
  const saved = await putFile(db, cutoutStoragePath(key), cut.png, "image/png", supabaseUrl);
  const { error } = await db.from("product_media").update({ image_url: saved.url, image_path: saved.path, image_status: "ready" }).eq("model_key", key);
  if (error) throw new Error(error.message);
  return { model_key: key, status: "rehosted", image_url: saved.url };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    const body = await req.json().catch(() => ({}));
    const action = body?.action === "rehost" ? "rehost" : body?.action === "auto" ? "auto" : "find";
    if (auth.userId && action !== "auto") {
      // Find photos and Approve are admin buttons. "auto" runs while any signed-in user works on a quote.
      const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization")! } } });
      const { data: owner } = await userDb.rpc("is_platform_owner");
      if (owner !== true) return json({ error: "Massair admins only" }, 403);
    }
    const keys = [...new Set((Array.isArray(body?.model_keys) ? body.model_keys : []).map((k: string) => normalizeModelCode(k)).filter(Boolean))].slice(0, MAX_UNITS) as string[];
    if (!keys.length) return json({ error: "model_keys is required" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const xaiKey = Deno.env.get("XAI_API_KEY") || "";
    const results = [];
    for (const key of keys) {
      try {
        results.push(action === "rehost" ? await rehostOne(db, key, supabaseUrl) : await lookupOne(db, key, xaiKey, supabaseUrl, action === "find"));
      } catch (err) {
        results.push({ model_key: key, status: "error", reason: err instanceof Error ? err.message : "failed" });
      }
    }
    return json({ results });
  } catch (err) {
    console.error("find-unit-photo", err instanceof Error ? err.message : err);
    return json({ error: err instanceof Error ? err.message : "Photo lookup failed" }, 500);
  }
});
