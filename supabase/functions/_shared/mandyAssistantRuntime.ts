/**
 * Server-side Mandy overlay chat loop. Tools are a fixed allowlist.
 * Writes never execute here — they return a signed pending confirmation.
 */
import {
  ASSISTANT_SYSTEM_RULES,
  FEATURE_REQUEST_LOGGED,
  PENDING_TTL_MS,
  assistantToolAllowed,
  isArgCheckError,
  isAssistantWriteTool,
  isSoftwareChangeRequest,
  signPendingWrite,
  stripClientTenantClaims,
  validateToolArgs,
  wrapUntrustedToolResult,
  type MandyTierName,
  type PendingWrite,
} from "./mandyGuard.ts";
import {
  assistantToolSchemas,
  prepareWrite,
  runReadTool,
  type AssistantCtx,
  type RichCard,
  type UserDb,
} from "./mandyAssistant.ts";
import { parseRecencyIntent } from "./mandyRecency.ts";

export type ChatMessage = { role: string; content?: unknown; tool_call_id?: string; tool_calls?: unknown };

export type AssistantChatResult = {
  text: string;
  cards: RichCard[];
  status?: string | null;
  pending?: {
    token: string;
    tool: string;
    summary: string;
    args: Record<string, unknown>;
  } | null;
  feature_request?: boolean;
};

type LlmOut =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; args: Record<string, unknown>; callId: string; assistant: ChatMessage }
  | { kind: "error"; error: string; status: number };

export const ASSISTANT_MODEL_TIMEOUT_MS = 18_000;

export async function callAssistantModel(
  key: string,
  model: string,
  messages: ChatMessage[],
  tools: unknown[],
): Promise<LlmOut> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ASSISTANT_MODEL_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages,
        tools,
        tool_choice: "auto",
        parallel_tool_calls: false,
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    const aborted = (e as { name?: string } | null)?.name === "AbortError";
    return { kind: "error", error: aborted ? "Mandy took too long to answer. Please try again." : "Mandy's brain could not be reached.", status: 504 };
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { kind: "error", error: `Mandy's brain returned ${res.status}. ${detail.slice(0, 240)}`, status: res.status };
  }
  const data = await res.json();
  const msg = data?.choices?.[0]?.message ?? {};
  const call = Array.isArray(msg.tool_calls) ? msg.tool_calls[0] : null;
  if (call?.function?.name) {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
    return {
      kind: "tool",
      name: String(call.function.name),
      args: stripClientTenantClaims(args),
      callId: String(call.id || "tool"),
      assistant: { role: "assistant", content: msg.content ?? "", tool_calls: [call] },
    };
  }
  return { kind: "text", text: String(msg.content ?? "").trim() };
}

export function sanitizeChatMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && typeof m === "object" && ["user", "assistant"].includes(String((m as ChatMessage).role)))
    .slice(-20)
    .map((m) => {
      const row = m as ChatMessage;
      return { role: String(row.role), content: String(row.content ?? "").slice(0, 2000) };
    });
}

export async function runAssistantChat(opts: {
  db: UserDb;
  ctx: AssistantCtx;
  messages: ChatMessage[];
  confirmSecret: string;
  xaiKey: string | null;
  model: string;
  callModel?: typeof callAssistantModel;
}): Promise<AssistantChatResult | { error: string; status: number }> {
  const lastUser = [...opts.messages].reverse().find((m) => m.role === "user");
  const utterance = String(lastUser?.content ?? "");

  if (isSoftwareChangeRequest(utterance) && !opts.ctx.isPlatformOwner) {
    const prepared = prepareWrite(opts.ctx, "log_feature_request", { summary: utterance.slice(0, 500) });
    if (!prepared.pending) return { text: FEATURE_REQUEST_LOGGED, cards: [], feature_request: true };
    const pending = await makePending(opts, prepared.pending.tool, prepared.pending.args, prepared.pending.summary);
    return {
      text: "I cannot change the Field Lynk app. I can log this as a feedback request for the platform owner.",
      cards: [],
      pending,
      feature_request: true,
    };
  }

  if (!opts.xaiKey) {
    const today = await runReadTool(opts.db, opts.ctx, "today_summary", {});
    return {
      text: "Mandy's chat brain is not configured, so here is today's live summary.",
      cards: today.cards,
      status: null,
    };
  }

  const recency = parseRecencyIntent(utterance);
  if (recency) {
    const tool = recency.entity === "invoice" ? "search_invoices"
      : recency.entity === "quote" ? "search_quotes"
      : recency.entity === "job" ? "search_jobs"
      : "search_customers";
    if (assistantToolAllowed(opts.ctx.tier, tool)) {
      const result = await runReadTool(opts.db, opts.ctx, tool, { latest: true, sent: recency.sent === true, limit: 1 });
      return { text: result.message, cards: result.cards, status: null, pending: null };
    }
  }

  const tools = assistantToolSchemas(opts.ctx.tier);
  const messages: ChatMessage[] = [
    { role: "system", content: `${ASSISTANT_SYSTEM_RULES}\nCompany: ${opts.ctx.companyName || "this company"}. Role tier: ${opts.ctx.tier}.` },
    ...opts.messages,
  ];
  const cards: RichCard[] = [];
  let status: string | null = null;
  const callModel = opts.callModel ?? callAssistantModel;

  for (let step = 0; step < 4; step += 1) {
    const out = await callModel(opts.xaiKey, opts.model, messages, tools);
    if (out.kind === "error") return { error: out.error, status: out.status === 429 ? 429 : 502 };
    if (out.kind === "text") {
      return { text: out.text || "How can I help?", cards, status: null, pending: null };
    }

    if (!assistantToolAllowed(opts.ctx.tier, out.name)) {
      messages.push(out.assistant);
      messages.push({
        role: "tool",
        tool_call_id: out.callId,
        content: wrapUntrustedToolResult(out.name, { ok: false, blocked: true, message: "That action is not available." }),
      });
      continue;
    }

    const checked = validateToolArgs(out.name, out.args);
    if (isArgCheckError(checked)) {
      messages.push(out.assistant);
      messages.push({
        role: "tool",
        tool_call_id: out.callId,
        content: wrapUntrustedToolResult(out.name, { ok: false, message: checked.error }),
      });
      continue;
    }

    if (isAssistantWriteTool(out.name)) {
      const prepared = prepareWrite(opts.ctx, out.name, checked.args);
      if (!prepared.pending) return { text: prepared.message, cards, pending: null };
      const pending = await makePending(opts, prepared.pending.tool, prepared.pending.args, prepared.pending.summary);
      return {
        text: prepared.pending.summary,
        cards,
        status: null,
        pending,
      };
    }

    status = statusLine(out.name, checked.args);
    const result = await runReadTool(opts.db, opts.ctx, out.name, checked.args);
    cards.push(...result.cards);
    messages.push(out.assistant);
    messages.push({ role: "tool", tool_call_id: out.callId, content: result.modelText });
  }

  return { text: cards.length ? "Here is what I found." : "I could not finish that just now.", cards, status: null };
}

async function makePending(
  opts: { ctx: AssistantCtx; confirmSecret: string },
  tool: PendingWrite["tool"],
  args: Record<string, unknown>,
  summary: string,
) {
  const pending: PendingWrite = {
    id: crypto.randomUUID(),
    userId: opts.ctx.userId,
    companyId: opts.ctx.companyId,
    tool,
    args,
    summary,
    exp: Date.now() + PENDING_TTL_MS,
  };
  return {
    token: await signPendingWrite(opts.confirmSecret, pending),
    tool,
    summary,
    args,
  };
}

function statusLine(tool: string, args: Record<string, unknown>): string {
  const q = String(args.query || "").trim();
  if (tool.startsWith("search_") && q) return `Checking ${q}…`;
  if (tool === "today_summary" || tool === "morning_brief") return "Checking today's jobs, quotes and leads…";
  if (tool === "cash_on_hand") return "Checking cash on hand…";
  if (tool === "housekeeping_summary") return "Checking No Open Holes…";
  return "Checking Field Lynk…";
}

export type { MandyTierName };
