import { supabase } from "@/integrations/supabase/client";
import { redactSecrets, stripSecretContext } from "@/lib/superAdmin";

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;
let stamps: number[] = [];
let reporting = false;

export function resetClientErrorLogForTests() {
  stamps = [];
  reporting = false;
}

function allowReport(): boolean {
  const now = Date.now();
  stamps = stamps.filter((t) => now - t < WINDOW_MS);
  if (stamps.length >= MAX_PER_WINDOW) return false;
  stamps.push(now);
  return true;
}

/** Fire-and-forget client error report. Never throws, never loops. */
export async function reportClientError(
  message: string,
  extra?: { stack?: string; componentStack?: string; severity?: string; route?: string },
): Promise<void> {
  if (reporting) return;
  if (!allowReport()) return;
  reporting = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const route = extra?.route ?? (typeof window !== "undefined" ? window.location.pathname : "");
    await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown> }).rpc("log_client_error", {
      p_message: redactSecrets(message).slice(0, 1000) || "Unknown client error",
      p_severity: extra?.severity || "error",
      p_route: route,
      p_context: stripSecretContext({
        stack: extra?.stack,
        component_stack: extra?.componentStack,
        href: typeof window !== "undefined" ? window.location.href : "",
      }),
    });
  } catch {
    /* swallow: logging must never break the app */
  } finally {
    reporting = false;
  }
}

export function installClientErrorReporting() {
  if (typeof window === "undefined") return;
  window.addEventListener("error", (event) => {
    void reportClientError(event.message || "Unhandled error", {
      stack: event.error?.stack,
      route: window.location.pathname,
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const message = reason?.message || String(reason || "Unhandled promise rejection");
    void reportClientError(message, {
      stack: reason?.stack,
      route: window.location.pathname,
    });
  });
}
