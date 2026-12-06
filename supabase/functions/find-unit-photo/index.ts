import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireUser } from "../_shared/auth.ts";
import { normalizeModelCode } from "../_shared/modelCode.ts";
import { outboundProductText } from "../_shared/productImageSearch.ts";
import {
  appendNote,
  candidatePages,
  classifyPhotoSource,
  extractPagePhotos,
  hostOf,
  isFetchablePublicUrl,
  isOwnPhotoUrl,
  pageNamesModel,
  photoStoragePath,
  sniffImage,
  sourceNote,
} from "../_shared/unitPhotoFinder.ts";

/**
 * Find one product photo per unit for Admin > Unit content ("Find photos" button).
 *
 * What it does
 * - find:   looks for a product PAGE that names the exact model code (the unit's saved product page first, then a
 *           web search for pages). Reads the photo from that page, saves a copy in our own product-media bucket and
 *           puts the unit under "To approve" with the source page recorded. Skips the unit when no page names the model.
 * - rehost: copies a photo that is only linked from another website (image_url outside our bucket) into our bucket.
 *
 * What it never does
 * - Never sets status (a unit stays draft until staff approve it), never touches prices, quotes or invoices.
 * - Never overwrites a photo that is already saved in our bucket.
 *
 * Access: signed-in Massair platform owners only (same rule as "Re-fetch").
 * Secrets: XAI_API_KEY (existing) is optional; without it only the unit's saved product page is used.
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

type Db = ReturnType<typeof createClient>;

const SEARCH_PROMPT = `You find web pages (not pictures) that show one exact air conditioner model.
Prefer the manufacturer's own South African page (for example samsung.com/za, midea.com/za), then other samsung.com / midea.com country pages for the same code, then South African dealers.
The page must name THIS exact model code. Do not return a sibling model, a different capacity, a category page or a PDF.
Reply with JSON only: {"pages":[{"url":"https page url"}]} with at most 5 pages. If none, reply {"pages":[]}.`;

async function searchPages(apiKey: string, text: string): Promise<string[]> {
  try {
    const res = await fetch("https://api.x.ai/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({ model: "grok-4", input: [{ role: "system", content: SEARCH_PROMPT }, { role: "user", content: text }], tools: [{ type: "web_search" }] }),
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

async function store(db: Db, modelKey: string, photo: { bytes: Uint8Array; mime: string; alpha: boolean }, supabaseUrl: string) {
  const path = photoStoragePath(modelKey, photo.mime, photo.alpha);
  const up = await db.storage.from(BUCKET).upload(path, photo.bytes, { contentType: photo.mime, upsert: true });
  if (up.error) throw new Error(up.error.message);
  return { path, url: `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${BUCKET}/${path}` };
}

async function findOne(db: Db, key: string, xaiKey: string, supabaseUrl: string) {
  const { data: row } = await db.from("product_media").select("model_key, model_code, brand, status, image_url, product_url, notes").eq("model_key", key).maybeSingle();
  if (!row) return { model_key: key, status: "not_found", reason: "no_unit_row" };
  if (isOwnPhotoUrl(row.image_url, supabaseUrl)) return { model_key: key, status: "skipped", reason: "already_has_photo" };
  if (row.image_url) return { model_key: key, status: "skipped", reason: "has_linked_photo_use_rehost" };

  const searched = xaiKey ? await searchPages(xaiKey, outboundProductText(row.brand, key)) : [];
  const pages = candidatePages(row, searched);
  const tried: string[] = [];
  for (const page of pages) {
    const html = await fetchPage(page);
    if (!html) { tried.push(`${hostOf(page)}: page did not load`); continue; }
    if (!pageNamesModel(html, key)) { tried.push(`${hostOf(page)}: page does not name ${key}`); continue; }
    for (const cand of extractPagePhotos(html, page, key).slice(0, 4)) {
      const photo = await downloadPhoto(cand.url);
      if (!photo) continue;
      const kind = classifyPhotoSource(page);
      const saved = await store(db, key, photo, supabaseUrl);
      const today = new Date().toISOString().slice(0, 10);
      // Image columns only. status stays as it is, so the unit lands under To approve as a draft.
      const { error } = await db.from("product_media").update({
        image_url: saved.url,
        image_path: saved.path,
        image_status: "ready",
        image_source_url: page,
        needs_review: true,
        fetch_error: null,
        fetched_at: new Date().toISOString(),
        notes: appendNote(row.notes, sourceNote(kind, page, cand.url, today)),
      }).eq("model_key", key);
      if (error) throw new Error(error.message);
      return { model_key: key, status: "found", source_kind: kind, source_page: page, image_url: saved.url, background: photo.alpha ? "transparent" : "plain" };
    }
    tried.push(`${hostOf(page)}: names the model but no usable photo`);
  }
  return { model_key: key, status: "not_found", reason: "no_page_with_exact_model", tried };
}

async function rehostOne(db: Db, key: string, supabaseUrl: string) {
  const { data: row } = await db.from("product_media").select("model_key, image_url").eq("model_key", key).maybeSingle();
  if (!row?.image_url) return { model_key: key, status: "not_found", reason: "no_photo" };
  if (isOwnPhotoUrl(row.image_url, supabaseUrl)) return { model_key: key, status: "skipped", reason: "already_in_our_storage", image_url: row.image_url };
  const photo = await downloadPhoto(row.image_url);
  if (!photo) return { model_key: key, status: "error", reason: "linked_photo_not_downloadable" };
  const saved = await store(db, key, photo, supabaseUrl);
  const { error } = await db.from("product_media").update({ image_url: saved.url, image_path: saved.path, image_status: "ready", needs_review: true }).eq("model_key", key);
  if (error) throw new Error(error.message);
  return { model_key: key, status: "rehosted", image_url: saved.url };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    if (auth.userId) {
      const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization")! } } });
      const { data: owner } = await userDb.rpc("is_platform_owner");
      if (owner !== true) return json({ error: "Massair admins only" }, 403);
    }
    const body = await req.json().catch(() => ({}));
    const action = body?.action === "rehost" ? "rehost" : "find";
    const keys = [...new Set((Array.isArray(body?.model_keys) ? body.model_keys : []).map((k: string) => normalizeModelCode(k)).filter(Boolean))].slice(0, MAX_UNITS) as string[];
    if (!keys.length) return json({ error: "model_keys is required" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const xaiKey = Deno.env.get("XAI_API_KEY") || "";
    const results = [];
    for (const key of keys) {
      try {
        results.push(action === "rehost" ? await rehostOne(db, key, supabaseUrl) : await findOne(db, key, xaiKey, supabaseUrl));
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
