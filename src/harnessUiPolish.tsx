/**
 * Signed-out preview of the cross-app UI polish batch.
 * Uses the live app CSS and shared components. Sample names only.
 *
 * Query: phase=before|after  theme=light|dark  panel=avatars|surfaces|toasts  view=desktop|phone
 */
import "./index.css";
import "@/components/v8/v8.css";
import "@/components/v8/glassDock.css";
import "@/components/dashboard/frosted/frosted.css";
import "@/components/dashboard/frosted/dixiDark.css";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { LogOut } from "lucide-react";
import { Toaster as RawSonner, toast as rawToast } from "sonner";
import { Toaster, toast, undoToast } from "@/components/ui/sonner";
import InitialsAvatar from "@/components/shared/InitialsAvatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Footer from "@/components/Footer";

const params = new URLSearchParams(location.search);
const phase = params.get("phase") === "before" ? "before" : "after";
const dark = params.get("theme") === "dark";
const panel = params.get("panel") || "avatars";
const phone = params.get("view") === "phone";

const root = document.documentElement;
root.classList.add("v7-shell");
root.classList.toggle("dark", dark);
root.classList.toggle("light", !dark);
root.style.colorScheme = dark ? "dark" : "light";
root.dataset.polish = phase;

const BEFORE_CSS = `
html[data-polish="before"] .v8-foot .fl-avatar,
html[data-polish="before"] .v8-user .fl-avatar { width: 32px !important; height: 32px !important; font-size: 12px !important; }
html[data-polish="before"] .v8-richer-halo .v8-rail-avatar { width: 40px !important; height: 40px !important; }
html[data-polish="before"] .fl-avatar { background: #64748b !important; color: #fff !important; border-radius: 999px !important; }
html[data-polish="before"] .fl-avatar-dot { display: none !important; }
html[data-polish="before"] .fl-card,
html[data-polish="before"] .fd-card { border-radius: 12px !important; box-shadow: 0 1px 2px rgba(15,25,40,.08) !important; }
html[data-polish="before"] .fd-mt,
html[data-polish="before"] .fl-well { border-radius: 18px !important; }
html[data-polish="before"] .fl-dropdown,
html[data-polish="before"] .fl-modal { border-radius: 6px !important; box-shadow: 0 4px 12px rgba(15,25,40,.18) !important; }
`;

function BeforeSkin() {
  if (phase !== "before") return null;
  return <style>{BEFORE_CSS}</style>;
}

function SidebarFoot({ collapsed }: { collapsed: boolean }) {
  if (collapsed) {
    return (
      <aside className="v8-richer-halo" style={{ width: 88, height: 280, borderRadius: 16, overflow: "hidden" }} data-testid="preview-rail">
        <div className="v8-side v8-rail flex h-full flex-col">
          <div className="v8-railfoot" style={{ marginTop: "auto" }}>
            <button type="button" className="v8-av v8-rail-avatar" aria-label="Account">
              {phase === "before"
                ? <span className="v8-av flex items-center justify-center rounded-full text-xs font-bold" style={{ width: 40, height: 40 }}>JB</span>
                : <InitialsAvatar name="Johan Botha" size={44} status="online" />}
            </button>
          </div>
        </div>
      </aside>
    );
  }
  return (
    <aside className="v8-richer-halo" style={{ width: 240, height: 280, borderRadius: 16, overflow: "hidden" }} data-testid="preview-expanded">
      <div className="v8-side flex h-full flex-col">
        <div className="v8-foot space-y-1 px-3 pb-3 pt-2" style={{ marginTop: "auto" }}>
          <div className="flex items-center gap-1.5">
            <button type="button" className="v8-user flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1.5 text-left">
              {phase === "before"
                ? <span className="v8-av flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold">JB</span>
                : <InitialsAvatar name="Johan Botha" size={44} status="online" className="v8-av" />}
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">Johan Botha</div>
                <div className="truncate text-xs text-white/70">Owner · admin</div>
              </div>
            </button>
            <button type="button" className="v8-icon-btn" title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function AvatarsPanel() {
  return (
    <div className="space-y-5 p-5" data-testid="panel-avatars">
      <h2 className="text-lg font-semibold">Sidebar footer avatar optical sizing</h2>
      <div className="flex flex-wrap gap-6">
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">Expanded</div>
          <SidebarFoot collapsed={false} />
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">Collapsed rail</div>
          <SidebarFoot collapsed />
        </div>
      </div>
      <h2 className="text-lg font-semibold">Hash-coloured initials</h2>
      <div className="flex flex-wrap items-end gap-4">
        {phase === "before" ? (
          <>
            {["Johan Botha", "Ann Naidoo", "Sipho Dlamini"].map((n) => (
              <span key={n} className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-500 text-xs font-bold text-white">{n.split(" ").map((w) => w[0]).join("")}</span>
            ))}
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-500 text-xs font-bold text-white">FL</span>
          </>
        ) : (
          <>
            <InitialsAvatar name="Johan Botha" size={44} status="online" />
            <InitialsAvatar name="Ann Naidoo" size={44} status="away" />
            <InitialsAvatar name="Sipho Dlamini" size={44} status="busy" />
            <InitialsAvatar name="Lebo Mokoena" size={44} status="offline" />
            <InitialsAvatar name="Field Lynk" kind="company" size={44} />
            <InitialsAvatar name="AC Super Service" kind="company" size={44} />
          </>
        )}
      </div>
      <p className="text-sm opacity-70">People stay circles. Companies and teams use rounded squares. Status dots sit at the bottom-right with a 2px surface ring.</p>
    </div>
  );
}

function SurfacesPanel() {
  return (
    <div className="space-y-5 p-5" data-testid="panel-surfaces">
      <h2 className="text-lg font-semibold">Concentric nested radii + elevation shadows</h2>
      <div className="fd-card fd-rc" style={{ maxWidth: 420 }}>
        <div className="fd-ct"><h2>Quotes this month</h2></div>
        <div className="fd-mini three">
          <div className="fd-mt"><span>Needed per day</span><b>R 4 200</b></div>
          <div className="fd-mt"><span>Won</span><b>12</b></div>
          <div className="fd-mt"><span>Open</span><b>5</b></div>
        </div>
      </div>
      <Card className="max-w-md">
        <CardHeader><CardTitle>Shared card</CardTitle></CardHeader>
        <CardContent>
          <div className="fl-well bg-muted p-3 text-sm">Inner well · radius = card − padding</div>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-4">
        <div className="fl-dropdown w-56 border bg-popover p-3 text-sm text-popover-foreground">Dropdown / popover · 0 12px 24px</div>
        <div className="fl-modal w-64 border bg-background p-4 text-sm shadow-[var(--shadow-modal)]">Modal / dialog · 0 24px 48px</div>
      </div>
    </div>
  );
}

function ToastPanel() {
  const fire = () => {
    if (phase === "before") {
      rawToast.info("Quote saved", { duration: Infinity });
      rawToast.warning("Deposit still due", { duration: Infinity });
      rawToast.error("Could not send invoice", { duration: Infinity });
      rawToast("Job archived", { duration: Infinity, action: { label: "Undo", onClick: () => undefined } });
      return;
    }
    toast.info("Quote saved", { duration: Infinity });
    toast.warning("Deposit still due", { duration: Infinity, action: { label: "Undo", onClick: () => undefined } });
    toast.error("Could not send invoice");
  };
  return (
    <div className={"relative min-h-[640px] " + (phone ? "w-[390px]" : "w-full")} data-testid="panel-toasts">
      <div className="p-5">
        <h2 className="text-lg font-semibold">{phone ? "Phone 390px · top edge" : "Desktop · bottom-right"}</h2>
        <p className="mt-1 text-sm opacity-70">Info, warning, persistent error, and Undo. Phone toasts stay clear of the frosted dock.</p>
        <Button className="mt-3" onClick={fire}>Show sample toasts</Button>
      </div>
      {phone && (
        <nav className="v8-tabs fixed bottom-0 inset-x-0 z-40 border-t" data-testid="v8-bottom-nav">
          <div className="fl-dock-tabs grid grid-cols-4 text-center text-xs">
            <span className="grid place-items-center">Home</span>
            <span className="grid place-items-center">Jobs</span>
            <span className="grid place-items-center">Money</span>
            <span className="grid place-items-center">More</span>
          </div>
        </nav>
      )}
      {phase === "before" ? <RawSonner position="bottom-right" visibleToasts={4} expand /> : <Toaster />}
    </div>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme={dark ? "dark" : "light"} forcedTheme={dark ? "dark" : "light"}>
    <div className={"app-surface min-h-screen " + (dark ? "dark" : "")} style={{ background: dark ? undefined : "#d7e0ea" }}>
      <BeforeSkin />
      {panel !== "toasts" && (
        <header className="border-b px-5 py-3 text-sm font-semibold">
          Field Lynk UI polish · {phase === "before" ? "Before" : "After"} · {dark ? "Dark" : "Light"} · {panel}
        </header>
      )}
      {panel === "surfaces" ? <SurfacesPanel /> : panel === "toasts" ? <ToastPanel /> : <AvatarsPanel />}
      {panel !== "toasts" && <Footer />}
      {panel === "toasts" && <ToastBoot />}
    </div>
    </ThemeProvider>
  );
}

function ToastBoot() {
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (phase === "before") {
        rawToast.info("Quote saved", { duration: Infinity });
        rawToast.warning("Deposit still due", { duration: Infinity });
        rawToast.error("Could not send invoice", { duration: Infinity });
        rawToast("Job archived", { duration: Infinity, action: { label: "Undo", onClick: () => undefined } });
        return;
      }
      toast.dismiss();
      toast.info("Quote saved", { duration: Infinity });
      toast.warning("Deposit still due", { duration: Infinity, action: { label: "Undo", onClick: () => undefined } });
      toast.error("Could not send invoice");
    }, 700);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}

createRoot(document.getElementById("root")!).render(<App />);
