/**
 * Natural recency requests for Mandy's server-side assistant chat.
 * Keep in step with src/lib/mandy/recencyIntent.ts.
 */

export type RecencyEntity = "invoice" | "quote" | "job" | "client";

export interface RecencyIntent {
  entity: RecencyEntity;
  sent?: boolean;
}

const RECENCY_WORD = /\b(last|latest|most recent|newest)\b/;
const FILLER = /\b(please|the|a|an|our|my|we|did|do|have|has|sent|send|made|make|open|show|me|what|was|is|for|of|that|this|one|just|can|you|could|would|pull|up|bring|give|get|view|see|look|at|on)\b/g;

function normalize(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function entityOf(text: string): RecencyEntity | null {
  if (/\binvoices?\b/.test(text)) return "invoice";
  if (/\b(quotes?|estimates?|quilts?|slides?)\b/.test(text)) return "quote";
  if (/\bjobs?\b/.test(text)) return "job";
  if (/\b(clients?|customers?)\b/.test(text)) return "client";
  return null;
}

export function parseRecencyIntent(raw: string): RecencyIntent | null {
  const text = normalize(raw);
  if (!text || /\band\b/.test(text)) return null;
  if (!RECENCY_WORD.test(text)) return null;
  const entity = entityOf(text);
  if (!entity) return null;
  const rest = text
    .replace(/\b(last|latest|most recent|newest|recent)\b/g, " ")
    .replace(/\b(invoices?|quotes?|estimates?|quilts?|slides?|jobs?|clients?|customers?)\b/g, " ")
    .replace(FILLER, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (rest) return null;
  return { entity, sent: entity === "invoice" && /\bsent\b/.test(text) };
}

export function isRecencyRef(value: unknown): boolean {
  const text = normalize(String(value ?? ""));
  if (!text) return false;
  if (/^(the )?(last|latest|most recent|newest|recent)( one)?$/.test(text)) return true;
  return parseRecencyIntent(text) != null || parseRecencyIntent(`open the ${text}`) != null;
}
