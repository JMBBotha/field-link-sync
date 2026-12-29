/**
 * mandy-handoff — store a dashboard Mandy hand-off.
 * Insert uses the service role. Phone Mandy / Vapi does not call this.
 *
 * Owner routing: is_platform_owner() only. A platform owner request is stored
 * as kind owner_request and posted to MANDY_HANDOFF_WEBHOOK_URL with
 * Authorization: Bearer <MANDY_HANDOFF_WEBHOOK_SECRET>. Every other tenant
 * is stored as feature_request, never forwarded, and stays reviewable.
 * platform_super_admin is not required for forwarding and grants no extra
 * data access. RLS is unchanged.
 *
 * The owner webhook is awaited so the reply matches what happened. Timeouts
 * and one immediate retry record webhook_status, webhook_attempts and
 * webhook_error. action "resend_undelivered" is cron or service-role only
 * and retries owner rows that are pending or failed, max 5 attempts.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser, isCronCall, authCorsHeaders } from "../_shared/auth.ts";
import { tierFor } from "../_shared/mandyPolicy.ts";
import { canDispatchCodeHandoff, handoffReply } from "../_shared/mandyGuard.ts";
import {
  MAX_WEBHOOK_ATTEMPTS,
  RESEND_UNDELIVERED_LIMIT,
  asSavedHandoff,
  buildHandoffWebhookBody,
  isOwnerHandoffKind,
  postHandoffWebhook,
  resendUndelivered,
  type DeliveryResult,
} from "../_shared/mandyHandoffWebhook.ts";

const cors = authCorsHeaders;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Db = ReturnType<typeof createClient>;

type HandoffSendRow = {
  id: string;
  company_id: string | null;
  user_id: string | null;
  role: string | null;
  summary: string;
  transcript: string | null;
  created_at: string;
  kind?: string | null;
  webhook_attempts?: number | null;
};

function serviceDb(): Db {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

function recordedStatus(result: DeliveryResult): "delivered" | "failed" | "pending" {
  if (result.status === "delivered") return "delivered";
  if (result.status === "skipped") return "pending";
  return "failed";
}

async function companyNameFor(db: Db, companyId: string | null): Promise<string | null> {
  if (!companyId) return null;
  const { data } = await db.from("companies").select("name").eq("id", companyId).maybeSingle();
  const name = (data as { name?: string | null } | null)?.name;
  return name ? String(name) : null;
}

async function requesterEmailFor(db: Db, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await db.auth.admin.getUserById(userId);
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

async function deliverStoredHandoff(db: Db, row: HandoffSendRow): Promise<DeliveryResult> {
  try {
    if (!isOwnerHandoffKind(row.kind ?? "owner_request")) {
      return { status: "skipped", error: "tenant request is not forwarded", attempts: 0 };
    }
    const prior = Number(row.webhook_attempts ?? 0) || 0;
    if (prior >= MAX_WEBHOOK_ATTEMPTS) {
      return { status: "failed", error: "max webhook attempts reached", attempts: 0 };
    }
    const [companyName, email] = await Promise.all([
      companyNameFor(db, row.company_id),
      requesterEmailFor(db, row.user_id),
    ]);
    const { raw } = buildHandoffWebhookBody({
      id: row.id,
      company_id: row.company_id,
      company_name: companyName,
      kind: row.kind ?? "owner_request",
      created_at: row.created_at,
      summary: row.summary,
      transcript: row.transcript,
      requested_by_email: email,
    });
    const result = await postHandoffWebhook({
      url: Deno.env.get("MANDY_HANDOFF_WEBHOOK_URL"),
      secret: Deno.env.get("MANDY_HANDOFF_WEBHOOK_SECRET"),
      rawBody: raw,
    });
    const status = recordedStatus(result);
    const attempts = Math.min(MAX_WEBHOOK_ATTEMPTS, prior + Math.max(result.attempts, result.status === "skipped" ? 0 : 1));
    await db.from("mandy_handoffs").update({
      webhook_status: status,
      webhook_error: result.error,
      webhook_attempts: attempts,
      webhook_sent_at: status === "delivered" ? new Date().toISOString() : null,
    }).eq("id", row.id);
    return { ...result, status: result.status === "skipped" ? "skipped" : status === "delivered" ? "delivered" : "failed" };
  } catch {
    try {
      await db.from("mandy_handoffs").update({
        webhook_status: "failed",
        webhook_error: "delivery failed before the webhook responded",
      }).eq("id", row.id);
    } catch { /* status write must not hide the original failure */ }
    return { status: "failed", error: "delivery failed before the webhook responded", attempts: 0 };
  }
}

async function runResendUndelivered(db: Db) {
  const { data, error } = await db.from("mandy_handoffs")
    .select("id, company_id, user_id, role, summary, transcript, created_at, status, webhook_status, webhook_attempts, kind")
    .eq("status", "open")
    .in("kind", ["owner_request", "code"])
    .in("webhook_status", ["pending", "failed"])
    .lt("webhook_attempts", MAX_WEBHOOK_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(RESEND_UNDELIVERED_LIMIT);
  if (error) return { ok: false, error: "Could not list undelivered hand-offs.", considered: 0, delivered: 0, failed: 0, skipped: 0 };
  const rows = (data ?? []) as Array<HandoffSendRow & { status: string; webhook_status: string }>;
  return resendUndelivered(rows, (handoff) => deliverStoredHandoff(db, handoff));
}

async function stampHandoff(db: Db, id: string, kind: string, tenant: boolean) {
  const patch: Record<string, unknown> = { kind };
  if (tenant) {
    patch.webhook_status = "skipped";
    patch.webhook_error = "tenant request is not forwarded";
  }
  try {
    const { error } = await db.from("mandy_handoffs").update(patch).eq("id", id);
    if (error && kind === "owner_request") {
      await db.from("mandy_handoffs").update({ ...patch, kind: "code" }).eq("id", id);
    }
  } catch { /* column lands with the migration */ }
}

async function existingWebhookStatus(db: Db, id: string): Promise<string | null> {
  const { data } = await db.from("mandy_handoffs").select("webhook_status").eq("id", id).maybeSingle();
  return (data as { webhook_status?: string | null } | null)?.webhook_status ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Invalid request body." }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const db = serviceDb();
  const cron = await isCronCall(req);
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const serviceRole = bearer.length > 0 && bearer === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  // Retry owner rows that are still pending or failed. Cron or service role only.
  if (body.action === "resend_undelivered") {
    if (!cron && !serviceRole) return json({ error: "Forbidden" }, 403);
    return json(await runResendUndelivered(db));
  }

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  if (!auth.userId) return json({ error: "Not authenticated" }, 401);

  const summary = String(body.summary ?? "").trim().slice(0, 2000);
  if (!summary) return json({ error: "summary required" }, 400);

  let companyId: string | null = null;
  const { data: prof } = await db.from("profiles").select("company_id, full_name").eq("id", auth.userId).maybeSingle();
  const profile = prof as { company_id?: string | null; full_name?: string | null } | null;
  companyId = profile?.company_id ?? null;

  const sales = await db.rpc("is_sales_rep", { _uid: auth.userId });
  const tech = await db.rpc("is_field_tech_only", { _uid: auth.userId });
  const role = tierFor(auth.roles, { salesRep: sales.data === true, techOnly: tech.data === true });

  // Owner webhook: verified platform owner only. Tenant users get a feedback row.
  const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const owner = await userDb.rpc("is_platform_owner");
  const isPlatformOwner = owner.data === true;
  const dispatchCode = canDispatchCodeHandoff({ roles: auth.roles, isPlatformOwner });
  const kind = dispatchCode ? "owner_request" : "feature_request";
  const page = typeof body.page === "string" ? body.page.slice(0, 300) : null;
  const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 4000) : null;
  const entityIds = body.entity_ids && typeof body.entity_ids === "object" ? body.entity_ids : {};

  const savedRpc = await db.rpc("save_mandy_handoff", {
    p_company_id: companyId,
    p_user_id: auth.userId,
    p_role: role,
    p_page: page,
    p_entity_ids: entityIds,
    p_transcript: transcript,
    p_summary: summary,
  });
  const saved = asSavedHandoff(savedRpc.data);

  const finish = async (id: string, createdAt: string, deduped: boolean) => {
    if (!deduped) await stampHandoff(db, id, kind, !dispatchCode);
    let webhookStatus: string | null = dispatchCode ? "pending" : "skipped";
    if (dispatchCode && !deduped) {
      const delivered = await deliverStoredHandoff(db, {
        id,
        company_id: companyId,
        user_id: auth.userId,
        role,
        summary,
        transcript,
        created_at: createdAt,
        kind,
        webhook_attempts: 0,
      });
      webhookStatus = delivered.status === "delivered" ? "delivered" : recordedStatus(delivered);
    } else if (dispatchCode && deduped) {
      webhookStatus = await existingWebhookStatus(db, id);
    }
    return json({
      ok: true,
      id,
      deduped,
      kind,
      webhook: dispatchCode && !deduped,
      webhook_status: webhookStatus,
      message: handoffReply({ ownerRouted: dispatchCode, webhookStatus }),
    });
  };

  if (savedRpc.error || !saved) {
    const missing = /save_mandy_handoff/i.test(savedRpc.error?.message ?? "") && /does not exist/i.test(savedRpc.error?.message ?? "");
    if (!missing) return json({ error: "Could not store the hand-off." }, 500);
    const { data, error } = await db.from("mandy_handoffs").insert({
      company_id: companyId,
      user_id: auth.userId,
      role,
      page,
      entity_ids: entityIds,
      transcript,
      summary,
      status: "open",
    }).select("id").maybeSingle();
    if (error || !data?.id) return json({ error: "Could not store the hand-off." }, 500);
    return finish(data.id, new Date().toISOString(), false);
  }

  return finish(saved.id, saved.created_at, saved.deduped);
});
