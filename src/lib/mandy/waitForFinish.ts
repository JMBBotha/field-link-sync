/**
 * Per-user "Don't interrupt me" for dashboard Mandy.
 * Default off keeps today's barge-in. The profile column is the store;
 * localStorage is a same-browser cache so the dock can read it before the round trip.
 */
import { supabase } from "@/integrations/supabase/client";

export const WAIT_FOR_FINISH_EVENT = "mandy-wait-for-finish";

export function waitForFinishKey(userId: string): string {
  return `mandy.waitForFinish.${userId}`;
}

export function readWaitForFinishCache(userId: string | null | undefined): boolean {
  if (!userId || typeof localStorage === "undefined") return false;
  return localStorage.getItem(waitForFinishKey(userId)) === "1";
}

export function writeWaitForFinishCache(userId: string, on: boolean) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(waitForFinishKey(userId), on ? "1" : "0");
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(WAIT_FOR_FINISH_EVENT, { detail: { userId, on } }));
}

export async function loadWaitForFinish(userId: string): Promise<boolean> {
  const cached = readWaitForFinishCache(userId);
  const { data, error } = await (supabase.from("profiles") as any).select("mandy_wait_for_finish").eq("id", userId).maybeSingle();
  if (error || !data) return cached;
  const on = data.mandy_wait_for_finish === true;
  writeWaitForFinishCache(userId, on);
  return on;
}

export async function saveWaitForFinish(userId: string, on: boolean): Promise<boolean> {
  writeWaitForFinishCache(userId, on);
  const { error } = await (supabase.rpc as any)("set_mandy_wait_for_finish", { p_on: on });
  if (error) {
    const fallback = await (supabase.from("profiles") as any).update({ mandy_wait_for_finish: on }).eq("id", userId);
    if (fallback.error) throw new Error(error.message || fallback.error.message);
  }
  return on;
}

/** Spoken toggle: "don't interrupt me" / "you can interrupt me". */
export function waitForFinishUtterance(utterance: string): boolean | null {
  const t = String(utterance || "").trim().toLowerCase().replace(/[.!?]+$/g, "").replace(/\s+/g, " ");
  if (!t) return null;
  if (/\b(don't|do not|dont) interrupt( me)?\b/.test(t) || /\bwait (until|till) i (finish|stop|am done)\b/.test(t) || /\bdon't cut me off\b/.test(t)) return true;
  if (/\b(you can|please) interrupt( me)?\b/.test(t) || /\binterrupt me again\b/.test(t) || /\bturn off don't interrupt\b/.test(t)) return false;
  return null;
}
