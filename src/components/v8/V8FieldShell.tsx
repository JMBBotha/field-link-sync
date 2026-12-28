import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import V8Sidebar, { useV8Role } from "./V8Sidebar";
import V8BottomNav from "./V8BottomNav";
import { useState } from "react";
import { V8BarContext } from "./v8BarContext";
import { useLocation } from "react-router-dom";
import BackButton from "@/components/shared/BackButton";
import CompanyLogo from "@/components/shared/CompanyLogo";
import { HomeLogoLink } from "@/components/shared/HomeLogoLink";
import { V8_HEADER_LOGO_CLASS, V8_HEADER_ROW_CLASS } from "@/components/shared/v8HeaderLogo";
import { isRootPath } from "@/lib/backNav";
import { cn } from "@/lib/utils";
import { useNavCollapsed } from "./useNavCollapsed";
import Footer from "@/components/Footer";

/** v8 Simple: tech /field pages inside the same shell (New layout, techs only). Admins and dispatchers see the page as before. */
export default function V8FieldShell({ children }: { children: React.ReactNode }) {
  const role = useV8Role();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [navCollapsed] = useNavCollapsed();
  const { pathname } = useLocation();
  const mapHero = pathname === "/field" || /^\/field\/jobs\/[^/]+$/.test(pathname);
  if (role !== "tech") return <>{children}</>;
  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-background" data-testid="v8-field-shell">
      {/* The sidebar runs the full height on lg+ (logo band top-left); the bar sits over the content column. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <V8Sidebar onCreateLead={() => {}} onSignOut={async () => { await supabase.auth.signOut(); navigate("/login"); }} mobileOpen={open} onMobileClose={() => setOpen(false)} />
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
      <header data-testid="v8-field-top-bar" className="v8-bar-over-halo v8-bar-hdr shrink-0 border-b z-20 bg-[var(--brand-bar)] border-[var(--brand-bar-bd)]">
        <div className={V8_HEADER_ROW_CLASS}>
          <HomeLogoLink data-testid="header-logo" className={cn("min-w-0 max-lg:shrink", !navCollapsed && "lg:hidden")} onNavigate={() => setOpen(false)}>
            <CompanyLogo className={cn(V8_HEADER_LOGO_CLASS, "max-w-full")} />
          </HomeLogoLink>
          {!isRootPath(pathname) && <BackButton />}
        </div>
      </header>
          <main data-scroll-root data-testid={mapHero ? "map-hero-frame" : undefined} className={mapHero ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "min-h-0 flex-1 overflow-auto scroll-bounce scroll-room"}><V8BarContext.Provider value={true}>{children}{!mapHero && <div className="fl-scroll-footer lg:hidden"><Footer /></div>}</V8BarContext.Provider></main>
          <V8BottomNav onOpenMenu={() => setOpen(true)} />
        </div>
      </div>
    </div>
  );
}
