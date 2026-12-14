/** Lead / bell cleanup (Johan 14 Dec 2026): mark a bell Handled or Not needed with an optional note,
 *  see it later under "Handled", and reopen it. Auto-closed bells come from the database
 *  (public.auto_close_notifications) with a note such as "Auto-closed: invoice paid". Nothing is deleted. */
export type Resolution = "handled" | "dismissed" | "auto";

export interface Resolvable {
  id: string;
  read: boolean;
  resolved_at?: string | null;
  resolution?: Resolution | string | null;
  resolution_note?: string | null;
}

export const NOTE_MAX = 500;

export const isResolved = (n: Pick<Resolvable, "resolved_at">): boolean => !!n.resolved_at;

/** Chip label for a closed bell. */
export const resolutionLabel = (n: Pick<Resolvable, "resolution">): string =>
  n.resolution === "dismissed" ? "Not needed" : n.resolution === "auto" ? "Auto-closed" : "Handled";

/** Note line under a closed bell. The chip already says "Auto-closed", so "Auto-closed: invoice paid" shows as "Invoice paid". */
export const resolutionNoteText = (n: Pick<Resolvable, "resolution_note">): string => {
  const t = (n.resolution_note || "").trim().replace(/^Auto-closed:\s*/i, "");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
};

export const cleanNote = (note?: string | null): string | null => {
  const t = (note || "").trim().slice(0, NOTE_MAX);
  return t ? t : null;
};

/** Row update for Handled / Not needed (also marks it read). */
export const resolvePatch = (resolution: "handled" | "dismissed", note: string | null | undefined, userId: string | null, now = new Date()) => ({
  resolved_at: now.toISOString(),
  resolved_by: userId,
  resolution,
  resolution_note: cleanNote(note),
  read: true,
});

/** Row update for Reopen: back on the open list (stays read). */
export const reopenPatch = () => ({ resolved_at: null, resolved_by: null, resolution: null, resolution_note: null });

/** Apply a patch to a local list. */
export function applyPatch<T extends Resolvable>(list: T[], ids: string[], patch: Partial<Resolvable>): T[] {
  const set = new Set(ids);
  return list.map((n) => (set.has(n.id) ? ({ ...n, ...patch } as T) : n));
}

/** Split one list into open (newest first) and handled (most recently closed first). */
export function splitOpenHandled<T extends Resolvable & { created_at: string }>(list: T[]): { open: T[]; handled: T[] } {
  const open = list.filter((n) => !isResolved(n)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const handled = list.filter(isResolved).sort((a, b) => String(b.resolved_at).localeCompare(String(a.resolved_at)));
  return { open, handled };
}
