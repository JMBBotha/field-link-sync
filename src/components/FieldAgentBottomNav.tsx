import VanDriveBy from "@/components/fun/VanDriveBy";
import { NavLink, useLocation } from "react-router-dom";
import { Home, ClipboardList, CalendarDays, Map, CloudOff, RefreshCw, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOfflineContext } from "@/contexts/OfflineContext";
import { useContext } from "react";
import { V8BarContext } from "@/components/v8/v8BarContext";
import { useIsSalaried } from "@/hooks/usePayType";
import BottomNavIndicator from "@/components/shared/BottomNavIndicator";

/**
 * Mobile bottom navigation for field technicians.
 * Route-driven (NavLink) so it stays in sync across /field/* pages.
 * Five tabs: Home / My Jobs / Schedule / Map / Earnings.
 */
const tabs = [
  { to: "/field", label: "Home", icon: Home, match: (p: string) => p === "/field" && !p.includes("view=map") },
  { to: "/field/my-jobs", label: "My Jobs", icon: ClipboardList, match: (p: string) => p.startsWith("/field/my-jobs") },
  { to: "/field/schedule", label: "Schedule", icon: CalendarDays, match: (p: string) => p.startsWith("/field/schedule") },
  { to: "/field?view=map", label: "Map", icon: Map, match: (p: string, s: string) => p === "/field" && s.includes("view=map") },
  { to: "/field/earnings", label: "Earnings", icon: Wallet, match: (p: string) => p.startsWith("/field/earnings") },
] as const;

const FieldAgentBottomNav = () => {
  const { pathname, search } = useLocation();
  const { isOnline, syncStatus } = useOfflineContext();
  const pending = syncStatus?.pendingCount ?? 0;
  // New layout: pure techs get the V8 bar (Today / Schedule / Earnings / More) from V8FieldShell, so this old bar hides.
  const v8Bar = useContext(V8BarContext);
  const salaried = useIsSalaried();
  const shown = tabs.filter((t) => !(salaried && t.to === "/field/earnings"));

  return (
    <>
      {/* Offline / pending indicator strip — sits just above the nav */}
      {(!isOnline || pending > 0) && (
        <div
          className={cn(
            "fixed left-0 right-0 z-50 md:hidden flex items-center justify-center gap-2 text-xs font-medium px-3 py-1.5",
            !isOnline
              ? "bg-amber-500/95 text-amber-950"
              : "bg-blue-500/95 text-white"
          )}
          style={{ bottom: "var(--fl-dock-clear, calc(68px + env(safe-area-inset-bottom)))" }}
        >
          {!isOnline ? (
            <>
              <CloudOff className="h-3.5 w-3.5" />
              Offline
              {pending > 0 && <span>· {pending} pending</span>}
            </>
          ) : (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Syncing {pending} pending {pending === 1 ? "change" : "changes"}
            </>
          )}
        </div>
      )}

      {!v8Bar && <nav
        className="v8-tabs fixed bottom-0 left-0 right-0 z-50 border-t border-[var(--brand-bar-bd)] bg-[var(--brand-bar)] text-white md:hidden"
      >
        <div className={cn("fl-dock-tabs grid", shown.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
          <BottomNavIndicator activeIndex={shown.findIndex((t) => t.match(pathname, search))} totalSlots={shown.length} />
          {shown.map((tab) => {
            const active = tab.match(pathname, search);
            return (
              <NavLink
                key={tab.label}
                to={tab.to}
                className={cn(
                  "v8-tab relative flex flex-col items-center justify-center gap-1 transition-colors",
                  active ? "is-active" : ""
                )}
              >
                <tab.icon className="h-6 w-6" strokeWidth={active ? 2.4 : 2} />
                <span className="text-xs font-medium leading-none">{tab.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>}
      <VanDriveBy bottomClass="bottom-[var(--fl-dock-clear,calc(4.5rem+env(safe-area-inset-bottom)))] md:bottom-2" />
    </>
  );
};

export default FieldAgentBottomNav;
