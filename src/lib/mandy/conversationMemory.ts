/**
 * Mandy overlay conversation memory.
 * Scoped per signed-in user and active company so a reopen continues the
 * last chat instead of wiping it and repeating the same greeting.
 */
import type { MandyChatTurn } from "./assistantUi";

export const MANDY_CHAT_LIMIT = 24;

export type MandyConversation = {
  turns: MandyChatTurn[];
  greeted: boolean;
  updatedAt: number;
};

const empty = (): MandyConversation => ({ turns: [], greeted: false, updatedAt: 0 });

export function mandyConversationKey(userId: string, companyId: string | null | undefined): string {
  return `mandy.chat.${userId}.${companyId || "none"}`;
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function cleanTurns(raw: unknown): MandyChatTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row) => row && typeof row === "object" && ((row as MandyChatTurn).role === "user" || (row as MandyChatTurn).role === "assistant"))
    .map((row) => {
      const turn = row as MandyChatTurn;
      const attachments = Array.isArray(turn.attachments)
        ? turn.attachments
          .filter((a) => a && typeof a.path === "string" && !String(a.path).includes("base64") && !String((a as { previewUrl?: string }).previewUrl || "").startsWith("data:"))
          .map((a) => ({
            id: String(a.id || a.path).slice(0, 80),
            path: String(a.path).slice(0, 240),
            name: String(a.name || "file").slice(0, 120),
            mime: String(a.mime || "image/jpeg").slice(0, 80),
            kind: a.kind === "pdf" ? "pdf" as const : "image" as const,
            ...(a.previewPath ? { previewPath: String(a.previewPath).slice(0, 240) } : {}),
            ...(Array.isArray(a.pagePaths) ? { pagePaths: a.pagePaths.map((p) => String(p).slice(0, 240)).slice(0, 4) } : {}),
          }))
        : [];
      return {
        role: turn.role,
        text: String(turn.text || "").slice(0, 2000),
        ...(Array.isArray(turn.cards) ? { cards: turn.cards } : {}),
        ...(attachments.length ? { attachments } : {}),
      };
    })
    .filter((turn) => turn.text.trim() || (turn.attachments && turn.attachments.length))
    .slice(-MANDY_CHAT_LIMIT);
}

export function loadMandyConversation(userId: string, companyId: string | null | undefined): MandyConversation {
  const store = storage();
  if (!store || !userId) return empty();
  try {
    const raw = store.getItem(mandyConversationKey(userId, companyId));
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as Partial<MandyConversation>;
    return {
      turns: cleanTurns(parsed.turns),
      greeted: parsed.greeted === true,
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return empty();
  }
}

export function saveMandyConversation(
  userId: string,
  companyId: string | null | undefined,
  next: { turns: MandyChatTurn[]; greeted: boolean },
): void {
  const store = storage();
  if (!store || !userId) return;
  const payload: MandyConversation = {
    turns: cleanTurns(next.turns),
    greeted: next.greeted === true,
    updatedAt: Date.now(),
  };
  try {
    store.setItem(mandyConversationKey(userId, companyId), JSON.stringify(payload));
  } catch { /* quota / private mode */ }
}

export function clearMandyConversation(userId: string, companyId: string | null | undefined): void {
  const store = storage();
  if (!store || !userId) return;
  try {
    store.removeItem(mandyConversationKey(userId, companyId));
  } catch { /* ignore */ }
}

/** Skip the canned opening when this company chat already greeted or still has turns. */
export function shouldSkipMandyGreeting(saved: Pick<MandyConversation, "turns" | "greeted">): boolean {
  return saved.greeted || saved.turns.length > 0;
}
