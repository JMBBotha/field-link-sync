/**
 * Mandy's open greeting.
 * First open of the Johannesburg day: full warm greeting, optional hook.
 * Later opens the same day: a short Hi / Hey, plus a hook only if something
 * new arrived (a design back from the designer).
 * Evening close or a goodbye gets a short sign-off.
 */
import { greetingFor, type GreetingProfile, type GreetingUserMeta } from "./greetingFor";
import { johannesburgHour } from "@/lib/roleHome";

export const GREET_REOPEN_MS = 60_000;
export const EVENING_CLOSE_HOUR = 17;

export type DayPart = "morning" | "afternoon" | "evening";

export type GreetingHook =
  | { kind: "design"; revision: string; id?: string }
  | { kind: "attention"; line: string; id?: string }
  | { kind: "carry"; topic: string }
  | null;

export type GreetingState = {
  lastFullDate: string;
  lastOpenAt: number;
  signedOffDate: string;
  lastHookId: string;
  recent: string[];
};

export function johannesburgDate(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

export function dayPartInJohannesburg(now = new Date()): DayPart {
  const h = johannesburgHour(now);
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

export function isEveningClose(now = new Date()): boolean {
  return johannesburgHour(now) >= EVENING_CLOSE_HOUR;
}

export function firstNameFrom(profile?: GreetingProfile | null, userMeta?: GreetingUserMeta | null): string {
  const named = greetingFor(profile, userMeta);
  const m = named.match(/^Hi\s+([^,]+),/i);
  return m?.[1]?.trim() || "";
}

const FULL: Record<DayPart, string[]> = {
  morning: ["Good morning, {name}.", "Morning {name}, good to see you."],
  afternoon: ["Good afternoon, {name}.", "Afternoon {name}, I'm here."],
  evening: ["Good evening, {name}.", "Evening {name}, I'm here."],
};

const BRIEF = ["Hi {name}", "Hey {name}"];

function fill(template: string, name: string): string {
  const who = name || "there";
  return template.replace(/\{name\}/g, who).replace(/\s+/g, " ").trim();
}

export function greetingStateKey(userId: string): string {
  return `mandy.greetState.${userId}`;
}

function store(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

const emptyState = (): GreetingState => ({
  lastFullDate: "",
  lastOpenAt: 0,
  signedOffDate: "",
  lastHookId: "",
  recent: [],
});

export function loadGreetingState(userId: string): GreetingState {
  const s = store();
  if (!s || !userId) return emptyState();
  try {
    const raw = JSON.parse(s.getItem(greetingStateKey(userId)) || "{}") as Partial<GreetingState>;
    return {
      lastFullDate: String(raw.lastFullDate || ""),
      lastOpenAt: Number(raw.lastOpenAt) || 0,
      signedOffDate: String(raw.signedOffDate || ""),
      lastHookId: String(raw.lastHookId || ""),
      recent: Array.isArray(raw.recent) ? raw.recent.map(String).slice(-5) : [],
    };
  } catch {
    return emptyState();
  }
}

export function saveGreetingState(userId: string, state: GreetingState): void {
  const s = store();
  if (!s || !userId) return;
  try { s.setItem(greetingStateKey(userId), JSON.stringify(state)); } catch { /* quota */ }
}

export function shouldGreetOnOpen(userId: string, now = Date.now()): boolean {
  const last = loadGreetingState(userId).lastOpenAt;
  if (!last) return true;
  return now - last >= GREET_REOPEN_MS;
}

export function hookId(hook: GreetingHook): string {
  if (!hook) return "";
  if (hook.kind === "design") return `design:${hook.id || hook.revision}`;
  if (hook.kind === "attention") return `attention:${hook.id || hook.line}`;
  return "";
}

export function hookSentence(hook: GreetingHook): string {
  if (!hook) return "";
  if (hook.kind === "design") return `The designer sent ${hook.revision} back.`;
  if (hook.kind === "attention") return hook.line;
  if (hook.kind === "carry") return `Want to carry on with ${hook.topic}?`;
  return "";
}

export function pickOpenGreeting(opts: {
  name: string;
  part: DayPart;
  firstOfDay: boolean;
  recent: string[];
  hook?: GreetingHook;
  allowCarryHook?: boolean;
  rand?: () => number;
}): string {
  const rand = opts.rand ?? Math.random;
  const pool = (opts.firstOfDay ? FULL[opts.part] : BRIEF).map((line) => fill(line, opts.name));
  const fresh = pool.filter((line) => !opts.recent.includes(line));
  const choices = fresh.length ? fresh : pool;
  const base = choices[Math.floor(rand() * choices.length)] || pool[0];
  const hook = opts.hook ?? null;
  const useHook = !!hook && (opts.firstOfDay || hook.kind === "design" || (opts.allowCarryHook && hook.kind !== "carry"));
  const laterDesign = !opts.firstOfDay && hook?.kind === "design";
  if (!useHook && !laterDesign) return base;
  if (!opts.firstOfDay && hook?.kind !== "design") return base;
  const sentence = hookSentence(hook);
  if (!sentence) return base;
  return `${base.replace(/[.!?]$/, "")}. ${sentence}`;
}

export function signOffLine(name: string): string {
  return name ? `See you tomorrow, ${name}.` : "See you tomorrow.";
}

export function isSignOffUtterance(text: string): boolean {
  const t = String(text || "").trim().toLowerCase().replace(/[.!?]+$/g, "").replace(/\s+/g, " ");
  if (!t || t.split(" ").length > 8) return false;
  return /^(?:mandy[, ]+)?(?:bye|goodbye|good night|goodnight|night|cheers)$/.test(t)
    || /^(?:that's|that is|i'm|i am) (?:it|done)(?: for today)?$/.test(t)
    || /^that's it for today$/.test(t)
    || /^done for (?:the day|today)$/.test(t);
}

export function topicFromLastTurn(text: string): string | null {
  const t = text.trim().replace(/[.!?]+$/, "");
  if (t.length < 8 || t.length > 60) return null;
  if (/^(hi|hello|hey|thanks|thank you|bye|goodbye)\b/i.test(t)) return null;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** Decide the line for this open and persist the new state. */
export function greetingForOpen(opts: {
  userId: string;
  name: string;
  hook?: GreetingHook;
  now?: Date;
  rand?: () => number;
}): { text: string | null; state: GreetingState } {
  const now = opts.now ?? new Date();
  const state = loadGreetingState(opts.userId);
  if (!shouldGreetOnOpen(opts.userId, now.getTime())) return { text: null, state };
  const today = johannesburgDate(now);
  const firstOfDay = state.lastFullDate !== today;
  const newDesign = opts.hook?.kind === "design" && hookId(opts.hook) !== state.lastHookId;
  const hook = firstOfDay ? (opts.hook ?? null) : (newDesign ? opts.hook ?? null : null);
  const text = pickOpenGreeting({
    name: opts.name,
    part: dayPartInJohannesburg(now),
    firstOfDay,
    recent: state.recent,
    hook,
    rand: opts.rand,
  });
  const next: GreetingState = {
    lastFullDate: firstOfDay ? today : state.lastFullDate,
    lastOpenAt: now.getTime(),
    signedOffDate: state.signedOffDate,
    lastHookId: hook ? hookId(hook) || state.lastHookId : state.lastHookId,
    recent: [...state.recent, text].slice(-5),
  };
  saveGreetingState(opts.userId, next);
  return { text, state: next };
}

export function markSignedOff(userId: string, now = new Date()): void {
  const state = loadGreetingState(userId);
  saveGreetingState(userId, { ...state, signedOffDate: johannesburgDate(now), lastOpenAt: now.getTime() });
}
