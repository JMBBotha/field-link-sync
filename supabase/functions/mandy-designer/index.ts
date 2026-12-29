/**
 * mandy-designer — 0800-BE-COOL design desk behind Mandy.
 * Reads plans, sizes rooms from the company rules and the live price list,
 * and writes a deterministic drawing layout. Mandy only hands off and relays.
 *
 * Uses the caller's JWT (RLS). XAI_API_KEY stays on the server.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser, authCorsHeaders } from "../_shared/auth.ts";
import {
  MANDY_ATTACHMENT_BUCKET,
  sanitizeAttachmentRefs,
  visionPathsFor,
  type MandyAttachmentRef,
} from "../_shared/mandyAttachments.ts";
import {
  DESIGNER_SYSTEM,
  applySizingAndCatalog,
  designerUserContent,
  parseDesignerJson,
  renderDesignSvg,
  revisionLetter,
  roomScheduleLines,
  type CatalogHit,
} from "../_shared/mandyDesigner.ts";
import type { DesignLayout } from "../_shared/mandyDrawing.ts";

const cors = authCorsHeaders;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("XAI_VISION_MODEL") || Deno.env.get("XAI_CHAT_MODEL") || "grok-4.20-0309-non-reasoning";

function userJwtClient(req: Request) {
  const authHeader = req.headers.get("Authorization") ?? "";
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
}

async function setStatus(db: ReturnType<typeof userJwtClient>, jobId: string, status: string, extra: Record<string, unknown> = {}) {
  await db.from("mandy_design_jobs").update({ status, ...extra }).eq("id", jobId);
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function downloadDataUrl(
  db: ReturnType<typeof userJwtClient>,
  path: string,
): Promise<string | null> {
  const { data, error } = await db.storage.from(MANDY_ATTACHMENT_BUCKET).download(path);
  if (error || !data) return null;
  const buf = new Uint8Array(await data.arrayBuffer());
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${bytesToB64(buf)}`;
}

async function loadCatalog(db: ReturnType<typeof userJwtClient>): Promise<CatalogHit[]> {
  const { data } = await db.from("live_supplier_products")
    .select("id, description, brand, btu_rating, capacity_btu, calculated_price, selling_price")
    .limit(400);
  return ((data || []) as Record<string, unknown>[]).map((p) => ({
    id: String(p.id || ""),
    name: [p.brand, p.description].filter(Boolean).join(" ").slice(0, 80) || "Unit",
    btu: Number(p.btu_rating || p.capacity_btu) || null,
    price: p.calculated_price != null ? Number(p.calculated_price) : (p.selling_price != null ? Number(p.selling_price) : null),
  })).filter((p) => p.id);
}

async function callDesigner(key: string, content: Array<Record<string, unknown>>): Promise<string> {
  const res = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      messages: [
        { role: "system", content: DESIGNER_SYSTEM },
        { role: "user", content },
      ],
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Design desk returned ${res.status}. ${detail.slice(0, 200)}`);
  }
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  if (!auth.userId) return json({ error: "Not authenticated" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }

  const db = userJwtClient(req);
  const { data: prof } = await db.from("profiles").select("company_id").eq("id", auth.userId).maybeSingle();
  const companyId = (prof as { company_id?: string } | null)?.company_id ?? null;
  if (!companyId) return json({ error: "Your account is not linked to a company." }, 403);

  const jobId = typeof body.job_id === "string" ? body.job_id : "";
  if (!jobId) return json({ error: "job_id required" }, 400);

  const { data: job, error: jobErr } = await db.from("mandy_design_jobs").select("*").eq("id", jobId).maybeSingle();
  if (jobErr || !job) return json({ error: "That design job is not available." }, 404);
  if (job.company_id !== companyId || job.user_id !== auth.userId) {
    return json({ error: "That design job is not available." }, 403);
  }

  const key = Deno.env.get("XAI_API_KEY");
  if (!key) {
    await setStatus(db, jobId, "failed", { error: "Design desk is not configured — add the secret XAI_API_KEY." });
    return json({ error: "Design desk is not configured — add the secret XAI_API_KEY." }, 500);
  }

  const inputs = (job.inputs && typeof job.inputs === "object" ? job.inputs : {}) as Record<string, unknown>;
  const attachments = sanitizeAttachmentRefs(inputs.attachments, companyId, auth.userId);
  const revisions = Array.isArray(job.revisions) ? job.revisions as Array<Record<string, unknown>> : [];
  const revision = revisionLetter(revisions.length);
  const previous = revisions.length ? (revisions[revisions.length - 1]?.layout as DesignLayout | undefined) ?? null : null;
  const change = typeof body.change === "string" ? body.change : (typeof inputs.change === "string" ? inputs.change : null);

  try {
    await setStatus(db, jobId, "reading");
    const imageDataUrls: { path: string; dataUrl: string }[] = [];
    for (const ref of attachments) {
      for (const path of visionPathsFor(ref)) {
        const dataUrl = await downloadDataUrl(db, path);
        if (dataUrl) imageDataUrls.push({ path, dataUrl });
      }
    }

    await setStatus(db, jobId, "sizing");
    const products = await loadCatalog(db);
    const content = designerUserContent({
      brief: String(job.brief || ""),
      revision,
      previous,
      change,
      attachments,
      imageDataUrls,
    });
    const raw = await callDesigner(key, content);
    let layout = parseDesignerJson(raw, revision);
    const queries: Record<string, string> = {};
    try {
      const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { rooms?: Array<{ name?: string; query?: string }> };
      for (const room of parsed.rooms || []) {
        if (room?.name && room.query) queries[room.name] = room.query;
      }
    } catch { /* queries stay empty; sizing still runs */ }
    layout = applySizingAndCatalog(layout, products, queries);
    if (!attachments.length) layout = { ...layout, mode: "schematic" };
    else layout = { ...layout, mode: "overlay" };
    if (job.client_name && !layout.client) layout = { ...layout, client: String(job.client_name) };

    await setStatus(db, jobId, "drawing");
    const planPath = attachments.flatMap((ref) => visionPathsFor(ref))[0];
    const planHref = planPath ? await downloadDataUrl(db, planPath) : null;
    const svg = renderDesignSvg(layout, { planHref });
    const svgPath = `${companyId}/${auth.userId}/${crypto.randomUUID()}.svg`;
    // SVG is stored as a drawing file. Bucket mime list includes image/svg+xml.
    const up = await db.storage.from(MANDY_ATTACHMENT_BUCKET).upload(svgPath, new Blob([svg], { type: "image/svg+xml" }), {
      contentType: "image/svg+xml",
      upsert: false,
    });
    if (up.error) throw new Error(up.error.message);

    await setStatus(db, jobId, "checking");
    const nextRev = {
      revision,
      layout,
      svg_path: svgPath,
      schedule: roomScheduleLines(layout),
      questions: layout.questions || [],
      created_at: new Date().toISOString(),
    };
    await db.from("mandy_design_jobs").update({
      status: "ready",
      revisions: [...revisions, nextRev],
      current_revision: revision,
      questions: layout.questions || [],
      error: null,
    }).eq("id", jobId);

    return json({
      ok: true,
      job_id: jobId,
      status: "ready",
      revision,
      schedule: nextRev.schedule,
      questions: nextRev.questions,
      svg_path: svgPath,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "The design desk could not finish.";
    await setStatus(db, jobId, "failed", { error: message.slice(0, 300) });
    return json({ error: message, status: "failed" }, 502);
  }
});
