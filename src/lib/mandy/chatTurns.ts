/**
 * One spoken utterance stays one user bubble. Interim captions update in
 * place; a later, longer final replaces the same in-progress turn.
 */
import type { MandyChatTurn } from "./assistantUi";

const norm = (text: string) => text.trim().replace(/[?!.,;:]+/g, "").replace(/\s+/g, " ").toLowerCase();

/** True when two transcripts are the same utterance growing or being corrected. */
export function relatedUtterance(prev: string, next: string): boolean {
  const a = norm(prev);
  const b = norm(next);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.startsWith(b) || b.startsWith(a);
}

/** Keep the longer wording when a partial and a fuller transcript belong together. */
export function fullerUtterance(prev: string, next: string): string {
  const a = prev.trim();
  const b = next.trim();
  if (!a) return b;
  if (!b) return a;
  if (!relatedUtterance(a, b)) return b;
  return b.length >= a.length ? b : a;
}

/**
 * Commit one clean user bubble. If the last turn is still that same spoken
 * request (no assistant reply yet), replace it instead of stacking partials.
 */
export function commitUserTurn(turns: MandyChatTurn[], text: string, attachments?: MandyChatTurn["attachments"]): MandyChatTurn[] {
  const said = text.trim() || (attachments?.length ? "Look at this photo." : "");
  if (!said) return turns;
  const last = turns[turns.length - 1];
  if (last?.role === "user" && relatedUtterance(last.text, said)) {
    const next = fullerUtterance(last.text, said);
    if (next === last.text) return turns;
    return [...turns.slice(0, -1), { ...last, text: next, ...(attachments?.length ? { attachments } : {}) }];
  }
  if (last?.role === "user" && last.text === said) return turns;
  return [...turns, { role: "user", text: said, ...(attachments?.length ? { attachments } : {}) }];
}

/** Drop leftover working lines so "Still on it…" cannot pile up under the real answer. */
export function dropWorkingFillers(turns: MandyChatTurn[]): MandyChatTurn[] {
  return turns.filter((turn) => !turn.filler);
}

/** One in-flight filler bubble. Replaces any earlier filler from this wait. */
export function attachWorkingFiller(turns: MandyChatTurn[], text: string): MandyChatTurn[] {
  const said = text.trim();
  if (!said) return dropWorkingFillers(turns);
  return [...dropWorkingFillers(turns), { role: "assistant", text: said, filler: true }];
}

/** Attach cards to the latest assistant turn, or append a new assistant turn. */
export function attachAssistantCards(turns: MandyChatTurn[], text: string, cards: MandyChatTurn["cards"]): MandyChatTurn[] {
  const cleaned = dropWorkingFillers(turns);
  const said = text.trim();
  const last = cleaned[cleaned.length - 1];
  if (last?.role === "assistant") {
    return [...cleaned.slice(0, -1), { ...last, text: said || last.text, ...(cards?.length ? { cards } : {}) }];
  }
  if (!said) return cleaned;
  return [...cleaned, { role: "assistant", text: said, ...(cards?.length ? { cards } : {}) }];
}
