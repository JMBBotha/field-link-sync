import { WifiOff, RefreshCw } from "lucide-react";
import { useOfflineContext } from "@/contexts/OfflineContext";
import { offlineMessage, queuedNote } from "@/lib/offlineCopy";

export function OfflineBanner() {
  const { isOnline, syncStatus } = useOfflineContext();
  const pending = syncStatus?.pendingCount ?? 0;

  // Online + nothing queued → hide
  if (isOnline && pending === 0) return null;

  // Online but still syncing queued ops → subtle blue pill
  if (isOnline && pending > 0) {
    return (
      <div
        className="fixed top-0 left-0 right-0 z-[100] bg-blue-600/90 text-white text-center text-xs font-medium flex items-center justify-center gap-2 backdrop-blur-sm shadow-md px-2 pb-2"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
        Syncing {pending} queued {pending === 1 ? "change" : "changes"}…
      </div>
    );
  }

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[100] bg-amber-700/90 text-white text-center text-sm font-medium flex items-center justify-center gap-2 backdrop-blur-sm shadow-md px-2 pb-2.5"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.625rem)" }}
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      {/* Honest copy (design 13): lists aren't cached on the device and most changes don't queue. */}
      <span data-testid="offline-message">{offlineMessage(false)}</span>
      {pending > 0 && (
        <span className="ml-1 inline-flex items-center rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">
          {queuedNote(pending)}
        </span>
      )}
    </div>
  );
}
