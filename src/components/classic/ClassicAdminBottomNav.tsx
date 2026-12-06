import { NavLink, useLocation } from "react-router-dom";
import { Home, Briefcase, Map, Menu, BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSalesRep } from "@/hooks/useSalesRep";
import { jobsTabFor } from "@/lib/visits";

interface AdminBottomNavProps {
  onOpenMenu: () => void;
}

const tabs = [
  { to: "/admin", label: "Home", icon: Home, exact: true },
  { to: "/admin/jobs", label: "Jobs", icon: Briefcase },
  { to: "/admin/map", label: "Map", icon: Map },
];

const ClassicAdminBottomNav = ({ onOpenMenu }: AdminBottomNavProps) => {
  const { pathname } = useLocation();
  const { isSalesRep } = useSalesRep();
  // Reps: Map is hidden (step 2); its slot becomes the read-only PDF price lists.
  const visibleTabs = isSalesRep
    ? [
        ...tabs
          .filter((t) => t.to !== "/admin/map")
          // P1: reps' "Jobs" slot becomes "Visits" (/admin/visits).
          .map((t) => (t.to === "/admin/jobs" ? { ...t, ...jobsTabFor(true) } : t)),
        { to: "/admin/price-lists", label: "Prices", icon: BookOpen },
      ]
    : tabs;
  const gridCols = visibleTabs.length + 1 === 3 ? "grid-cols-3" : "grid-cols-4";

  const isActive = (to: string, exact?: boolean) =>
    exact ? pathname === to : pathname === to || pathname.startsWith(to + "/");

  return (
    <nav
      className="v8-tabs lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t text-white"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className={cn("grid h-full", gridCols)}>
        {visibleTabs.map((tab) => {
          const active = isActive(tab.to, tab.exact);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors",
                active ? "text-white" : "text-white/75 hover:text-white"
              )}
            >
              {active && <span className="absolute top-1 h-1 w-8 rounded-full bg-white" />}
              <tab.icon className="h-5 w-5" />
              <span className="text-xs font-medium">{tab.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={onOpenMenu}
          className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] text-white/75 hover:text-white transition-colors"
        >
          <Menu className="h-5 w-5" />
          <span className="text-xs font-medium">Menu</span>
        </button>
      </div>
    </nav>
  );
};

export default ClassicAdminBottomNav;
