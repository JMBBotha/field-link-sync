/**
 * visit-prep (public token endpoint)
 *
 * Optional, skippable 3-tap customer pre-visit step (quote-link style):
 *   1. Roughly how many rooms (1, 2, 3, 4+)
 *   2. Which rooms (multi-select: bedroom, lounge, office, kitchen, other)
 *   3. Optional photo upload
 *
 * Sends NO reminders or chasers. If the customer skips it, nothing happens.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const VALID_COUNTS = new Set(["1", "2", "3", "4+"]);
const VALID_ROOMS = new Set(["bedroom", "lounge", "office", "kitchen", "other"]);

function formatSast(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = d.toLocaleTimeString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${day} at ${time} SAST`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  if (req.method === "GET") {
    const token = new URL(req.url).searchParams.get("token")?.trim();
    if (!token || token.length < 8) return json({ error: "Invalid link" }, 400);

    const { data: row, error } = await db
      .from("sales_visit_prep_tokens")
      .select("id, company_id, job_id, room_count, room_types, photo_paths, skipped, submitted_at, jobs(scheduled_for)")
      .eq("public_token", token)
      .maybeSingle();

    if (error || !row) return json({ error: "Visit link not found" }, 404);

    return json({
      ok: true,
      companyName: "Massair CT (Pty) Ltd",
      marketingName: "0800-BE-COOL",
      visitWhen: formatSast((row.jobs as any)?.scheduled_for ?? null),
      answers: {
        roomCount: row.room_count ?? null,
        roomTypes: Array.isArray(row.room_types) ? row.room_types : [],
        photoCount: Array.isArray(row.photo_paths) ? row.photo_paths.length : 0,
        skipped: !!row.skipped,
        submittedAt: row.submitted_at ?? null,
      },
    });
  }

  if (req.method === "POST") {
    let payload: any = {};
    try {
      payload = await req.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const token = String(payload.token ?? "").trim();
    if (!token || token.length < 8) return json({ error: "Invalid link" }, 400);

    const { data: row, error } = await db
      .from("sales_visit_prep_tokens")
      .select("id, company_id, job_id, lead_id, photo_paths")
      .eq("public_token", token)
      .maybeSingle();

    if (error || !row) return json({ error: "Visit link not found" }, 404);

    const skipped = Boolean(payload.skipped);
    const roomCount =
      !skipped && typeof payload.roomCount === "string" && VALID_COUNTS.has(payload.roomCount)
        ? payload.roomCount
        : null;
    const roomTypes =
      !skipped && Array.isArray(payload.roomTypes)
        ? Array.from(new Set(payload.roomTypes.filter((r: unknown): r is string => typeof r === "string" && VALID_ROOMS.has(r))))
        : [];

    const existingPhotos = Array.isArray(row.photo_paths) ? [...row.photo_paths] : [];

    // Optional single photo upload (base64 data URL or raw base64, max ~6 MB)
    if (!skipped && typeof payload.photoBase64 === "string" && payload.photoBase64.length > 0 && payload.photoBase64.length < 8_500_000) {
      const cleaned = payload.photoBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      const mime = typeof payload.photoMime === "string" && payload.photoMime.startsWith("image/") ? payload.photoMime : "image/jpeg";
      const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
      const bytes = Uint8Array.from(atob(cleaned), (c) => c.charCodeAt(0));
      const storagePath = `visit-prep/${row.company_id}/${row.job_id}/${Date.now()}.${ext}`;
      const { error: uploadErr } = await db.storage.from("job-photos").upload(storagePath, bytes, {
        contentType: mime,
        upsert: false,
      });
      if (!uploadErr) {
        existingPhotos.push(storagePath);
        if (row.lead_id) {
          await db.from("job_photos").insert({
            lead_id: row.lead_id,
            storage_path: storagePath,
            caption: "Uploaded by client before sales visit",
          });
        }
      }
    }

    const nowIso = new Date().toISOString();
    const { error: updateErr } = await db
      .from("sales_visit_prep_tokens")
      .update({
        room_count: roomCount,
        room_types: roomTypes,
        photo_paths: existingPhotos,
        skipped,
        submitted_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", row.id);

    if (updateErr) return json({ error: updateErr.message }, 500);

    return json({ ok: true, skipped, savedAt: nowIso });
  }

  return json({ error: "Method not allowed" }, 405);
});
