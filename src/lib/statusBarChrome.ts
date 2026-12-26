/** iPhone Safari 26/27 ignores theme-color and tints the status bar from
 *  body / a qualifying top bar. Keep those paints on the same colour as the
 *  header (staff chrome) or the login canvas (signed-out pages). */

export const STATUS_BAR = {
  light: "#136386",
  dark: "#2B3138",
  v7Dark: "#2A3B52",
  authLight: "#EEF3F8",
  authDark: "#05080C",
} as const;

export type StatusBarKind = "app" | "auth" | "page";

const AUTH_EXACT = new Set(["/", "/login", "/auth", "/onboarding", "/set-password", "/pending-approval"]);

export function statusBarKind(pathname: string): StatusBarKind {
  if (AUTH_EXACT.has(pathname) || pathname.startsWith("/signup")) return "auth";
  if (pathname.startsWith("/admin") || pathname.startsWith("/field") || pathname.startsWith("/dev/")) return "app";
  return "page";
}

export function statusBarColor(kind: StatusBarKind, opts: { dark: boolean; v7Shell: boolean }): string {
  if (kind === "auth") return opts.dark ? STATUS_BAR.authDark : STATUS_BAR.authLight;
  if (opts.dark && opts.v7Shell) return STATUS_BAR.v7Dark;
  if (opts.dark) return STATUS_BAR.dark;
  return STATUS_BAR.light;
}

const setThemeColor = (color: string) => {
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", color);
};

/** Paint html/body and theme-color so the iOS status-bar zone matches the page top. */
export function applyStatusBarChrome(pathname = typeof location === "undefined" ? "/" : location.pathname) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const kind = statusBarKind(pathname);
  root.classList.toggle("fl-app-chrome", kind === "app");
  root.classList.toggle("fl-auth-page", kind === "auth");
  const dark = root.classList.contains("dark");
  const v7Shell = root.classList.contains("v7-shell");
  const color = statusBarColor(kind, { dark, v7Shell });
  root.style.setProperty("--fl-status-bar", color);
  setThemeColor(color);
}

export function watchStatusBarChrome(getPath: () => string) {
  if (typeof document === "undefined") return () => undefined;
  const apply = () => applyStatusBarChrome(getPath());
  apply();
  const obs = new MutationObserver(apply);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}
