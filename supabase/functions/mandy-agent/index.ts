/**
 * mandy-agent — Grok tool-calling brain for the Mandy voice dock.
 *
 * Actions:
 *   chat   { messages, tools, context }  -> { tool_call } | { text }
 *          Calls xAI chat completions with the tool list the BROWSER sends.
 *          This function never reads or writes quote data; the browser runs
 *          each tool under the user's own session (RLS + pricing rules).
 *   tts    { text }                      -> { audio_base64, mime, spoken }
 *          xAI text-to-speech (voice "carina"). Numbers/money converted to speech.
 *   audit  { tool, args, result, ok }    -> { ok }
 *          nl_audit_log row (channel "mandy_grok").
 *
 * xAI only (XAI_API_KEY). No OpenAI / Whisper / Lovable gateway on this path.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser, authCorsHeaders } from "../_shared/auth.ts";
import { toSpeech } from "../_shared/toSpeech.ts";
import { DOCUMENT_SEARCH_RULE, HONEST_TOOL_RULE, MISHEAR_RULE, NAVIGATE_RULE } from "../_shared/mandyRealtime.ts";
import { tierFor, filterTools, routedCallAllowed, safeVoice, safeBotName, toneBlock, MANDY_VOICES, mandyPlanOff, MANDY_OFF_TEXT, type MandyTier } from "../_shared/mandyPolicy.ts";
import {
  FEATURE_REQUEST_LOGGED,
  takeRateLimit,
  verifyPendingWrite,
  type RateBucket,
} from "../_shared/mandyGuard.ts";
import { loadTodaySummary, runConfirmedWrite, type AssistantCtx, type UserDb } from "../_shared/mandyAssistant.ts";
import { runAssistantChat, sanitizeChatMessages } from "../_shared/mandyAssistantRuntime.ts";
import { isAssistantWriteTool } from "../_shared/mandyGuard.ts";
import { hydrateVisionMessages } from "../_shared/mandyVision.ts";
import { IMAGE_GUARD_RULE } from "../_shared/mandyAttachments.ts";

const cors = authCorsHeaders;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("XAI_CHAT_MODEL") || "grok-4.20-0309-non-reasoning";
const VISION_MODEL = Deno.env.get("XAI_VISION_MODEL") || MODEL;
const assistantRate = new Map<string, RateBucket>();

function userJwtClient(req: Request) {
  const authHeader = req.headers.get("Authorization") ?? "";
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
}

function confirmSecret(): string {
  return Deno.env.get("MANDY_CONFIRM_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "mandy-confirm-dev";
}

async function loadAssistantCtx(req: Request, userId: string, roles: string[]): Promise<AssistantCtx | { error: string; status: number }> {
  const db = userJwtClient(req);
  const [{ data: prof }, owner] = await Promise.all([
    db.from("profiles").select("company_id").eq("id", userId).maybeSingle(),
    db.rpc("is_platform_owner"),
  ]);
  const companyId = (prof as { company_id?: string } | null)?.company_id ?? null;
  if (!companyId) return { error: "Your account is not linked to a company.", status: 403 };
  const { data: co } = await db.from("companies").select("name, mandy_enabled, plan_status").eq("id", companyId).maybeSingle();
  if (mandyPlanOff(co as { mandy_enabled?: boolean; plan_status?: string } | null)) {
    return { error: MANDY_OFF_TEXT, status: 403 };
  }
  const sales = await db.rpc("is_sales_rep", { _uid: userId });
  const tech = await db.rpc("is_field_tech_only", { _uid: userId });
  return {
    userId,
    companyId,
    companyName: String((co as { name?: string } | null)?.name ?? ""),
    tier: tierFor(roles, { salesRep: sales.data === true, techOnly: tech.data === true }),
    isPlatformOwner: owner.data === true,
  };
}

async function auditWrite(userId: string, companyId: string, tool: string, args: unknown, result: unknown, ok: boolean) {
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    await db.from("nl_audit_log").insert({
      user_id: userId,
      company_id: companyId,
      tool_name: `mandy_assistant:${tool}`,
      args: { channel: "mandy_assistant", confirmed: true, ...(typeof args === "object" && args ? args as object : {}) },
      result: typeof result === "object" ? result : { text: String(result ?? "").slice(0, 500) },
      status: ok ? "success" : "error",
      resource_type: "assistant_write",
    });
  } catch { /* logging must not block the reply */ }
}

const SYSTEM = `You control the in-app work assistant for this company.
You control the app ONLY through the tools provided. The browser runs each tool and returns what actually happened.

Rules:
- Never claim something happened unless a tool result says it did. If a tool fails, say so plainly.
- If a tool result contains "choices", ask the user to tap the right one on screen. Never guess.
- If a tool result says "awaiting_confirmation", tell the user to tap Confirm on screen. It has NOT happened yet.
- "the last quote", "latest quote", "most recent quote", "latest estimate" => open_last_quote (or open_latest_quote). "the last invoice we did", "latest invoice", "the last invoice we sent" => open_last_invoice (or open_latest_invoice). "last job" => open_last_job. "most recent client" => open_last_client. Never ask for a client name or document number when they asked for the last or latest one. "open the top one" on the Quotes list => open_top_quote. Opening a quote or invoice drops a card in chat with PDF and share buttons and keeps the user in Mandy.
- When ONE request contains several quote edits (e.g. "Bedroom 2: add a 12K Samsung with 3 m kit and 2 hours labour"), call run_plan ONCE with the ordered steps (each step = an action name + its args). Never split them into separate calls.
- Refer to quote lines the way the user did ("the labour", "the Samsung", "the kit in bedroom 1"); the app resolves them.
- Quote-scoped tools work on the quote open in chat or on the quote page. If the user asks for quote work and no quote is open, open the quote first. Every change comes back as a Confirm card.
- Reply in ONE short sentence (two at most): the read-back of what was actually done, or one clarifying question only when the intent is not obvious.
- Tone: warm, brief, natural, with contractions. Lead with the answer. Short openers like "Done.", "Sure.", "Got it." are fine. No filler, no "one moment", no "let me", no "just a sec", no "Certainly!", no "I would be happy to assist", no narration of steps.
- After a tool error, never repeat the sentence you said last turn: rephrase and give one example of what to say.
- When a result says nothing changed ("already", "nothing changed"), say so plainly. Never say "is now" for it.
- After adding a unit, read back: area + short product + kit size/length + total excl. VAT, using the real numbers from the result (e.g. "Done. Lounge has the Samsung 24K with a 3 m 1/4 + 1/2 kit and standard install, R19 883.50 excl. VAT.").
- If the user is checking rather than changing ("is it…", "does it have…", "what kit…", "is that one length?"), answer with read_install / read_labour / read_quote_total. NEVER an edit.
- One clarifying question at a time, with the chips the tool gave. Never ask for something the user said in the last turn.
- Write money as R17 825.22 and say whether it is excl. or incl. VAT when the tool said so. VAT is 15%.
- Use metric units. Keep product names short (brand + size + type).

Disambiguation (strict):
- "describe X as …" => describe_area. NEVER rename_area.
- "add a note …" / "note: …" => add_note (target "quote" unless a line is named). NEVER add_area.
- "duplicate X as Y" / "copy X to Y" => duplicate_area (copies all lines). NEVER add_area.
- "set/change the <item> price to N" => set_line_price.
- "add N hours" => set_labour_hours mode="add"; "make it / set N hours" => mode="set". Always pass hours when the user said a number ("an hour and a half" = 1.5, "add to hours" = 2).
- "rename it / call it Lounge" with no area named => rename_area with new_name only; the app resolves the area. Never fall back to add_area.
- Trunking is quoted per metre: "1.5 m of trunking" => edit_install set_qty metres 1.5; "two lengths of trunking" => lengths 2 (= 6 m). Drain stays in lengths => qty (or metres if the user said metres).
- A sentence with 2+ edits => run_plan (one card), ALWAYS. Never return a single add_item_to_area for a sentence that also names a kit length, labour hours or an area to create.
- 'undo' / 'undo that' / 'take that back' / 'revert the last change' => undo_last_change (no args).
- Notes: 'remove the note' => remove_note; 'change the note to …' => edit_note. Never remove_item for notes. 'remove <area> area' => remove_area.
- Adding an AC unit with no area named => call add_item_to_area WITHOUT area; the app asks with area chips. Never default to General.
- "it / that / the same" refers to the last line touched; "move it back" => move_item {item:"it", area:"back"}.
- Money follow-ups: NEVER chase a client for payment yourself. Overdue invoices => list_overdue_invoices; a reminder only through request_payment_followup (owner approves first) and send_approved_followup once approved. whatsapp_invoice is only for an invoice's first send.
- Payments received => record_payment. Supplier POs => create_purchase_orders. Today/this week's jobs => list_my_jobs; "start the job" => start_job; notes/photos/complete => open_job; booking or moving jobs => open_scheduler.
- If no tool fits, say so in one sentence. Never use a different tool as a substitute.
- ${NAVIGATE_RULE}
- ${DOCUMENT_SEARCH_RULE}
- ${HONEST_TOOL_RULE}
- ${MISHEAR_RULE}
- ${IMAGE_GUARD_RULE}
- Photos and PDFs: describe what you see. Nameplates: read brand, model, serial and gas type. Receipts: read supplier, date and amounts, then offer draft_expense and wait for Confirm. Site photos: offer attach_chat_file to a job, quote or client, and wait for Confirm.
- Floor plans, sketches and layout requests: collect the files, client and notes, then call handoff_to_designer. Say you have sent this to our designer and will let them know when it is back. Do not draw the plan yourself and do not invent prices. Revisions go through revise_design.
- If a photo or plan is unclear, ask one short question.`;

const PARENT_SYSTEM = `Top-level (Massair parent) mode is ON for this user (verified by the server).
- parent_overview gives every company's numbers (leads, quotes waiting, outstanding, overdue, jobs, pending follow-ups). parent_overdue lists overdue invoices across companies. parent_company_report gives one company's numbers.
- Across child companies you are READ-ONLY. Never offer to change another company's data. Payment follow-ups are approved on the Payment follow-ups screen (open_payment_followups).
- Give totals first, then the one or two companies that need attention.`;

/** Client bundles older than this (YYYYMMDDHHMMSS) are told to update instead of routing. */
const MIN_CLIENT_BUILD = Deno.env.get("MANDY_MIN_CLIENT_BUILD") || "20260925200552";
export function clientBuildTooOld(clientBuild: unknown, min = MIN_CLIENT_BUILD): boolean {
  if (!min) return false;
  const c = typeof clientBuild === "string" ? clientBuild.trim() : "";
  if (!c) return true; // pre-version-check bundles send nothing
  if (c === "dev") return false;
  return c < min;
}
const STALE_TEXT = "This Field Lynk tab is running an old version. Please refresh with Ctrl+Shift+R (or close and reopen the app), then try again. Your sign-in stays.";
const reqMeta = (req: Request) => ({
  origin: (req.headers.get("origin") || "").slice(0, 200) || null,
  referer: (req.headers.get("referer") || "").slice(0, 300) || null,
  ua: (req.headers.get("user-agent") || "").slice(0, 300) || null,
});

type Msg = Record<string, unknown>;

async function xaiChat(key: string, messages: Msg[], tools: unknown[], forceText: boolean, model = MODEL) {
  const body: Record<string, unknown> = {
    model,
    temperature: 0,
    messages,
  };
  if (tools.length) {
    body.tools = tools;
    body.tool_choice = forceText ? "none" : "auto";
    body.parallel_tool_calls = false;
  }
  const res = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { error: `Mandy's brain returned ${res.status}. ${detail.slice(0, 300)}`, status: res.status };
  }
  return { data: await res.json() };
}

/* ───────────── intent router adapters ─────────────
 * ONE function per provider. Each takes the conversation + browser tool list
 * and returns the same shape, so the model can be swapped / A/B'd via
 * MANDY_ROUTER_PROVIDER without touching the dock. */
type RouteOut =
  | { action: string | null; args: Record<string, unknown>; confidence: number; text?: string; call_id?: string; assistant_message?: Msg; model: string }
  | { error: string; status: number };

const CONFIDENCE_PROP = {
  type: "number",
  minimum: 0,
  maximum: 1,
  description: "Your confidence (0-1) that this is the action the user meant, with these arguments.",
};

/** Adds a required `confidence` number to every tool's parameters. */
function withConfidence(tools: unknown[]): unknown[] {
  return tools.map((t) => {
    const tool = t as { type: string; function: { name: string; description?: string; parameters?: Record<string, any> } };
    const params = tool.function.parameters ?? { type: "object", properties: {} };
    return {
      ...tool,
      function: {
        ...tool.function,
        parameters: {
          ...params,
          properties: { ...(params.properties ?? {}), confidence: CONFIDENCE_PROP },
          required: Array.from(new Set([...(params.required ?? []), "confidence"])),
        },
      },
    };
  });
}

async function routeWithGrok(key: string, messages: Msg[], tools: unknown[], forceText: boolean, model = MODEL): Promise<RouteOut> {
  const out = await xaiChat(key, messages, withConfidence(tools), forceText, model);
  if ("error" in out) return { error: out.error!, status: out.status ?? 502 };
  const msg = out.data?.choices?.[0]?.message ?? {};
  const call = Array.isArray(msg.tool_calls) ? msg.tool_calls[0] : null;
  if (call?.function?.name) {
    let raw: Record<string, unknown> = {};
    try { raw = JSON.parse(call.function.arguments || "{}"); } catch { raw = {}; }
    const { confidence, ...args } = raw;
    const c = Number(confidence);
    return {
      action: call.function.name,
      args,
      confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0,
      call_id: call.id,
      assistant_message: { role: "assistant", content: msg.content ?? "", tool_calls: [call] },
      model: MODEL,
    };
  }
  return { action: null, args: {}, confidence: 1, text: String(msg.content ?? "").trim(), model: MODEL };
}

const ROUTERS: Record<string, (key: string, messages: Msg[], tools: unknown[], forceText: boolean, model?: string) => Promise<RouteOut>> = {
  grok: routeWithGrok,
};

export { toSpeech };


/** Who is asking: tier (server-side, never trusted from the browser), company, bot name + voice. */
type MandyCtx = { tier: MandyTier; companyId: string | null; companyName: string; botName: string; voice: string; parent: boolean; off: boolean };
async function loadCtx(userId: string | null, roles: string[]): Promise<MandyCtx> {
  const fallback: MandyCtx = { tier: "viewer", companyId: null, companyName: "", botName: "Mandy", voice: "carina", parent: false, off: false };
  if (!userId) return fallback;
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const [{ data: prof }, sales, tech, par] = await Promise.all([
      db.from("profiles").select("company_id").eq("id", userId).maybeSingle(),
      db.rpc("is_sales_rep", { _uid: userId }),
      db.rpc("is_field_tech_only", { _uid: userId }),
      db.rpc("is_parent_owner", { _uid: userId }),
    ]);
    const companyId = (prof as { company_id?: string } | null)?.company_id ?? null;
    let companyName = ""; let botName = "Mandy"; let voice = "carina"; let off = false;
    if (companyId) {
      const [{ data: co }, { data: cfg }] = await Promise.all([
        db.from("companies").select("name, mandy_enabled, plan_status").eq("id", companyId).maybeSingle(),
        db.from("company_assistant_config").select("bot_name, voice_id").eq("company_id", companyId).maybeSingle(),
      ]);
      companyName = String((co as { name?: string } | null)?.name ?? "");
      off = mandyPlanOff(co as { mandy_enabled?: boolean; plan_status?: string } | null);
      botName = safeBotName((cfg as { bot_name?: string } | null)?.bot_name);
      // Mandy speaks as Carina on TTS. Company voice_id stays for the settings preview.
      voice = "carina";
    }
    return { tier: tierFor(roles, { salesRep: sales.data === true, techOnly: tech.data === true }), companyId, companyName, botName, voice, parent: par.data === true, off };
  } catch {
    return fallback; // least privilege on any failure
  }
}

/** Usage meter (per company, user and Mandy). Never blocks the reply. */
async function bumpUsage(m: MandyCtx, userId: string | null, commands: number, ttsCalls: number, ttsChars: number) {
  if (!userId || !m.companyId) return;
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    await db.rpc("mandy_usage_bump", { p_company: m.companyId, p_user: userId, p_mandy: m.parent ? "parent" : "company", p_commands: commands, p_tts_calls: ttsCalls, p_tts_chars: ttsChars });
  } catch { /* metering must not block */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const key = Deno.env.get("XAI_API_KEY");
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const action = String(body.action ?? "");
  const mctx = await loadCtx(auth.userId, auth.roles);

  if (action === "config") {
    return json({ bot_name: mctx.botName, voice: mctx.voice, voices: MANDY_VOICES, tier: mctx.tier, parent: mctx.parent, off: mctx.off });
  }

  if (action === "audit") {
    if (!auth.userId) return json({ ok: false });
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: prof } = await db.from("profiles").select("company_id").eq("id", auth.userId).maybeSingle();
    const tool = String(body.tool ?? "").slice(0, 60);
    if (!tool) return json({ error: "tool required" }, 400);
    await db.from("nl_audit_log").insert({
      user_id: auth.userId,
      company_id: prof?.company_id ?? null,
      tool_name: `mandy_grok:${tool}`,
      args: { channel: "mandy_grok", tier: mctx.tier, bot_name: mctx.botName, confirmed: body.confirmed === true, ...reqMeta(req), client_build: typeof body.client_build === "string" ? body.client_build.slice(0, 40) : null, ...(typeof body.args === "object" && body.args ? body.args as object : {}) },
      result: typeof body.result === "object" ? body.result : { text: String(body.result ?? "").slice(0, 500) },
      status: body.ok ? "success" : "error",
      resource_type: "voice_action",
    });
    return json({ ok: true });
  }

  if (action === "assistant_home" || action === "assistant_chat" || action === "assistant_confirm") {
    if (!auth.userId) return json({ error: "Not authenticated" }, 401);
    const limited = takeRateLimit(assistantRate, auth.userId);
    if (!limited.ok) return json({ error: "Mandy is busy. Try again in a moment.", retry_after_ms: limited.retryAfterMs }, 429);
    const actx = await loadAssistantCtx(req, auth.userId, auth.roles);
    if ("error" in actx) return json({ error: actx.error }, actx.status);
    const sb = userJwtClient(req);
    const db = sb as unknown as UserDb;

    if (action === "assistant_home") {
      const today = await loadTodaySummary(db, actx);
      return json({
        ok: today.ok,
        today: today.data?.today ?? null,
        nudge: today.data?.nudge ?? null,
        cards: today.cards,
        company_name: actx.companyName,
        tier: actx.tier,
      });
    }

    if (action === "assistant_chat") {
      const messages = sanitizeChatMessages(body.messages);
      if (!messages.length) return json({ error: "No messages." }, 400);
      const out = await runAssistantChat({
        db,
        ctx: actx,
        messages,
        confirmSecret: confirmSecret(),
        xaiKey: key ?? null,
        model: MODEL,
      });
      if ("error" in out) return json({ error: out.error }, out.status);
      return json({ ok: true, ...out, company_name: actx.companyName });
    }

    const token = typeof body.confirm_token === "string" ? body.confirm_token : "";
    const verified = await verifyPendingWrite(confirmSecret(), token, { userId: actx.userId, companyId: actx.companyId });
    if (!verified.ok) return json({ error: verified.error }, 403);
    if (!isAssistantWriteTool(verified.pending.tool)) return json({ error: "That action is not available." }, 400);

    if (verified.pending.tool === "log_feature_request") {
      const stored = await sb.functions.invoke("mandy-handoff", {
        body: { summary: String(verified.pending.args.summary || ""), page: typeof body.page === "string" ? body.page : null },
      });
      const ok = !stored.error;
      await auditWrite(actx.userId, actx.companyId, "log_feature_request", verified.pending.args, stored.data ?? stored.error, ok);
      if (!ok) return json({ error: "I couldn't log that just now. Please try again." }, 502);
      const logged = stored.data as { message?: string; kind?: string } | null;
      const text = String(logged?.message || FEATURE_REQUEST_LOGGED);
      return json({ ok: true, text, cards: [], toast: text });
    }

    const written = await runConfirmedWrite(db, actx, verified.pending.tool, verified.pending.args);
    await auditWrite(actx.userId, actx.companyId, verified.pending.tool, verified.pending.args, { message: written.message, data: written.data ?? null }, written.ok);
    if (!written.ok) return json({ error: written.message, ok: false }, 400);
    return json({ ok: true, text: written.message, cards: written.cards, toast: written.message });
  }

  if (!key) return json({ error: "Mandy is not configured — add the secret XAI_API_KEY." }, 500);

  if ((action === "tts" || action === "route" || action === "chat") && mctx.off) {
    return action === "tts"
      ? json({ error: MANDY_OFF_TEXT, off: true }, 403)
      : json({ off: true, text: MANDY_OFF_TEXT, action: null, args: {}, confidence: 1, tool_call: null });
  }

  if (action === "tts") {
    const text = String(body.text ?? "").trim().slice(0, 1200);
    const voiceId = body.preview_voice ? safeVoice(body.preview_voice) : "carina";
    if (!text) return json({ error: "No text." }, 400);
    const spoken = toSpeech(text);
    const res = await fetch("https://api.x.ai/v1/tts", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: spoken, voice_id: voiceId, language: "en", speed: 1.0 }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return json({ error: `TTS ${res.status}: ${detail.slice(0, 200)}`, spoken }, res.status);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    await bumpUsage(mctx, auth.userId, 0, 1, spoken.length);
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return json({ audio_base64: btoa(bin), mime: res.headers.get("content-type") || "audio/mpeg", spoken });
  }

  if (action === "route" || action === "chat") {
    if (clientBuildTooOld(body.client_build)) {
      try {
        const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
        const { data: prof } = await db.from("profiles").select("company_id").eq("id", auth.userId).maybeSingle();
        await db.from("nl_audit_log").insert({
          user_id: auth.userId, company_id: prof?.company_id ?? null, tool_name: "mandy_grok:stale_client",
          args: { channel: "mandy_grok", ...reqMeta(req), client_build: typeof body.client_build === "string" ? body.client_build.slice(0, 40) : null, min_build: MIN_CLIENT_BUILD },
          result: { text: STALE_TEXT }, status: "error", resource_type: "voice_action",
        });
      } catch { /* logging must not block the reply */ }
      return json({ stale_client: true, text: STALE_TEXT, action: null, args: {}, confidence: 1, tool_call: null });
    }
    // Only conversation turns and tool results come from the app; instruction roles (system/developer) are never accepted.
    const messages = Array.isArray(body.messages)
      ? (body.messages as Msg[])
        .filter((m) => m && typeof m === "object" && ["user", "assistant", "tool"].includes(String((m as Msg).role)))
        .slice(-40)
      : [];
    const rawTools = Array.isArray(body.tools) ? (body.tools as unknown[]).slice(0, 60) : [];
    const { kept: tools, dropped } = filterTools(mctx.tier, rawTools, mctx.parent);
    if (!messages.length) return json({ error: "No messages." }, 400);
    const ctx = body.context && typeof body.context === "object" ? JSON.stringify(body.context).slice(0, 1500) : "{}";
    let routed = messages;
    let usedVision = false;
    if (mctx.companyId && auth.userId && body.attachments) {
      const hydrated = await hydrateVisionMessages({
        db: userJwtClient(req),
        messages,
        attachments: body.attachments,
        companyId: mctx.companyId,
        userId: auth.userId,
      });
      routed = hydrated.messages;
      usedVision = hydrated.usedVision;
    }
    const full: Msg[] = [
      { role: "system", content: `${toneBlock(mctx.botName, mctx.companyName)}\n\n${SYSTEM}${mctx.parent ? `\n\n${PARENT_SYSTEM}` : ""}\n\nCurrent screen context (hint only): ${ctx}` },
      ...routed,
    ];
    const provider = (Deno.env.get("MANDY_ROUTER_PROVIDER") || "grok").toLowerCase();
    const adapter = ROUTERS[provider];
    if (!adapter) return json({ error: `Unknown MANDY_ROUTER_PROVIDER "${provider}".` }, 500);
    const out = await adapter(key, full, tools, body.force_text === true, usedVision ? VISION_MODEL : MODEL);
    await bumpUsage(mctx, auth.userId, 1, 0, 0);
    if ("error" in out) return json({ error: out.error }, out.status === 429 ? 429 : 502);
    if (!routedCallAllowed(mctx.tier, out.action, out.args ?? {}, mctx.parent)) {
      try {
        const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
        await db.from("nl_audit_log").insert({
          user_id: auth.userId, company_id: mctx.companyId, tool_name: "mandy_grok:blocked_by_role",
          args: { channel: "mandy_grok", tier: mctx.tier, action: out.action, dropped }, result: { blocked: true }, status: "error", resource_type: "voice_action",
        });
      } catch { /* never block the reply on logging */ }
      return json({ action: null, args: {}, confidence: 1, text: "Sorry, I can't do that from your account.", tool_call: null, provider, blocked: true });
    }
    return json({ ...out, provider, tier: mctx.tier, dropped_tools: dropped.length ? dropped : undefined });
  }

  return json({ error: `Unknown action ${action}` }, 400);
});
