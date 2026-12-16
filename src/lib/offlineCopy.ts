/**
 * Offline wording (design 13, 16 Dec 2026), kept honest about what the app does today:
 * - The service worker is push-only (no fetch/caching), and React Query is not persisted, so job lists are not saved on the device.
 * - Only some actions queue in IndexedDB and sync later (job completion, job photos, used parts, old FieldAgent lead updates).
 * So the general banner says to reconnect; the queued count is shown only when something really is queued.
 */
export const OFFLINE_FULL_SYNC = "You're offline. Showing what was last loaded. Changes will save when you're back online.";
export const OFFLINE_RECONNECT = "You're offline. Reconnect to save changes.";

/** Pass true only if the screen's data is cached on the device AND all its changes queue. Nothing qualifies today. */
export function offlineMessage(cachedAndQueued: boolean): string {
  return cachedAndQueued ? OFFLINE_FULL_SYNC : OFFLINE_RECONNECT;
}

export function queuedNote(pending: number): string | null {
  if (pending <= 0) return null;
  return `${pending} ${pending === 1 ? "change" : "changes"} saved on this device, sent when you're back online`;
}

export const LOAD_ERROR = { title: "Jobs could not load", why: "Check the connection and try again. Nothing was lost." };
