import JobLocationShare from "@/components/jobs/JobLocationShare";
import { useEffect, useState } from "react";
import { ContractGate } from "@/components/plans/ContractGate";
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useTheme } from "@/hooks/useTheme";
import CreateLeadDialog from "@/components/CreateLeadDialog";
import Footer from "@/components/Footer";
import VanDriveBy from "@/components/fun/VanDriveBy";

import { useQuery } from "@tanstack/react-query";
import NewAdminHeader from "@/components/admin/NewAdminHeader";
import V8Sidebar, { useV8Role } from "@/components/v8/V8Sidebar";
import "@/components/dashboard/frosted/frosted.css";
import "@/components/dashboard/frosted/dixiDark.css";
import V8BottomNav from "@/components/v8/V8BottomNav";
import GlobalSearchDialog from "@/components/GlobalSearchDialog";
import NLCommandBar from "@/components/admin/NLCommandBar";

import { useAssistantContextTracker } from "@/hooks/useAssistantContextTracker";
import { WelcomeTourDialog } from "@/components/admin/WelcomeTourDialog";
import RoleAccentStrip from "@/components/RoleAccentStrip";
import HotLeadBanner from "@/components/heartbeat/HotLeadBanner";
import InvoiceDueBanner from "@/components/invoiceDue/InvoiceDueBanner";
import PaidInFullReviewHost from "@/components/lifecycle/PaidInFullReviewHost";
import ArchivedCompanyBanner from "@/components/company/ArchivedCompanyBanner";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useEventSounds } from "@/hooks/useEventSounds";
import { withTimeout } from "@/lib/withTimeout";

const AdminLayout = () => {
  useEventSounds();
  const [showCreateLead, setShowCreateLead] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMode, setAssistantMode] = useState<"text" | "voice">("voice");


  const { user, loading: authLoading } = useAuth();
  const { companyId: myCompanyId } = useUserCompanyId();
  const currentUserId = user?.id ?? "";

  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { resolvedTheme, toggleTheme } = useTheme();
  // v8 Simple is the only admin layout (Johan 14 Dec 2026: "the old view is not coming back"). The old Classic layout and its switch are gone.
  const SidebarC = V8Sidebar;
  const BottomNavC = V8BottomNav;
  // v7 frosted look (Johan approved the v7 dashboard 17 Dec 2026 23:01; 23:41: "keep the teal grey colours we have now"): from lg up, admin, owner and sales get the rounded top-bar pieces (compact search, round Ask Mandy, bell, profile pill). Colours stay the live #315 teal-navy, yellow and grey. Techs never get it.
  const v8Role = useV8Role();
  const v7Shell = v8Role !== "tech";
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("v7-shell", v7Shell);
    return () => root.classList.remove("v7-shell");
  }, [v7Shell]);
  // Keeps Mandy aware of the page / record the operator currently has open.
  useAssistantContextTracker();

  // Global Cmd+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const pageTitles: Record<string, string> = {
    "/admin": "Home",
    "/admin/map": "Map",
    "/admin/customers": "Clients",
    "/admin/jobs": "Jobs",
    "/admin/jobs/dispatch": "Jobs & Dispatch",
    "/admin/my-jobs": "My Jobs",
    "/admin/jobs-map": "Live Tracking",
    "/admin/dispatch": "Dispatch calendar",
    "/admin/schedule": "Schedule",
    "/admin/commissions": "Commissions",
    "/admin/quotes": "Quotes",
    "/admin/templates": "Templates",
    "/admin/invoices": "Invoices",
    "/admin/expenses": "Expenses",
    "/admin/bank": "Bank (FNB)",
    "/admin/agreements": "Agreements",
    "/admin/catalog": "Product Catalog",
    "/admin/inventory": "Inventory",
    "/admin/reports": "Reports",
    "/admin/reports/advanced": "Advanced Reports",
    "/admin/reports/aging": "Accounts Aging",
    "/admin/reports/sales-by-client": "Sales by Client",
    "/admin/reports/sales-by-product": "Sales by Product",
    "/admin/reports/vat": "VAT Report",
    "/admin/analytics": "Analytics",
    "/admin/notifications": "Notifications",
    "/admin/audit": "Audit Log",
    "/admin/import": "CSV Import",
    "/admin/settings": "Settings",
    "/admin/team": "Team",
    "/admin/billing": "Billing & Subscription",
    "/admin/suppliers": "Supplier Database",
    "/admin/companies": "Company Management",
    "/admin/super": "Super-Admin Console",
  };
  const pageTitle = pageTitles[location.pathname] || "Admin Dashboard";
  // Dashboard and map pages own their mobile bottom spacing so their map surfaces
  // can extend cleanly to the bottom navigation.
  const isMapHeroPage =
    location.pathname === "/admin" ||
    location.pathname === "/admin/map" ||
    location.pathname === "/admin/jobs-map";

  const { data: myCompanyStatus } = useQuery({
    queryKey: ["company-status", myCompanyId],
    enabled: !!myCompanyId,
    queryFn: async () => {
      const { data } = await supabase.from("companies").select("status").eq("id", myCompanyId!).maybeSingle();
      return data?.status ?? null;
    },
  });

  const { data: pendingRequestsCount = 0 } = useQuery({
    queryKey: ["pending-change-requests-count"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("lead_change_requests")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending");
      if (error) throw error;
      return count || 0;
    },
    refetchInterval: 30000,
  });

  const userId = user?.id ?? null;
  // One access check per person. Coming back to /admin (the quote editor lives outside this
  // shell) or a token refresh must not blank the whole app while roles are read again.
  const access = useQuery({
    queryKey: ["admin-shell-access", userId],
    enabled: !authLoading && !!userId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ ok: true } | { ok: false; redirect: "/field" | "/onboarding" }> => {
      const [{ data: roles, error: rolesErr }, { data: profile, error: profileErr }] = await Promise.all([
        withTimeout(
          supabase.from("user_roles").select("role").eq("user_id", userId as string),
          8000,
          "Checking your access is taking too long.",
        ),
        withTimeout(
          supabase.from("profiles").select("onboarding_completed, company_id").eq("id", userId as string).maybeSingle(),
          8000,
          "Loading your profile is taking too long.",
        ),
      ]);
      if (rolesErr) throw rolesErr;
      const userRoles = roles?.map(r => r.role) || [];
      const hasAdminAccess = userRoles.some(r => ["admin", "dispatcher", "viewer"].includes(r));
      if (!hasAdminAccess) return { ok: false, redirect: "/field" };
      if (profileErr) throw profileErr;
      if (!profile?.onboarding_completed && !profile?.company_id) return { ok: false, redirect: "/onboarding" };
      return { ok: true };
    },
  });
  const allowed = access.data?.ok === true;
  const redirectTo = access.data && access.data.ok === false ? access.data.redirect : null;

  useEffect(() => {
    if (authLoading) return;
    if (!userId) { navigate("/login", { replace: true }); return; }
    if (redirectTo) navigate(redirectTo, { replace: true });
  }, [authLoading, userId, redirectTo, navigate]);

  const handleSignOut = async () => {
    try {
      await withTimeout(
        supabase.auth.signOut({ scope: "local" }),
        8000,
        "Sign-out is taking too long.",
      );
    } catch (err) {
      console.error("AdminLayout signOut error:", err);
    }
    navigate("/login");
  };

  const shellError = !allowed && access.isError
    ? (access.error instanceof Error ? access.error.message : "Could not load your account.")
    : null;

  if (!allowed && (authLoading || access.isPending) && !shellError) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-primary/40 animate-pulse" />
          <p className="text-sm text-muted-foreground animate-fade-in">Loading...</p>
        </div>
      </div>
    );
  }

  if (shellError) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background p-4">
        <div className="max-w-sm w-full space-y-4 text-center">
          <p className="font-semibold text-foreground">Couldn't load your account</p>
          <p className="text-sm text-muted-foreground">{shellError}</p>
          <div className="flex gap-2 justify-center">
            <Button onClick={() => { void access.refetch(); }}>Retry</Button>
            <Button variant="outline" onClick={() => { void handleSignOut(); }}>Sign out</Button>
          </div>
        </div>
      </div>
    );
  }

  if (!allowed) return null;


  const sidebarEl = (
      <SidebarC
        onSearch={() => setSearchOpen(true)}
        onCreateLead={() => setShowCreateLead(true)}
        onSignOut={handleSignOut}
        pendingRequestsCount={pendingRequestsCount}
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
      />
  );
  const column = (
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <RoleAccentStrip />
        <HotLeadBanner />
        <InvoiceDueBanner />
        <PaidInFullReviewHost />
        <ArchivedCompanyBanner status={myCompanyStatus} />


        {/* Mobile search lives in the header icon (GlobalSearchDialog) — no fat sticky strip */}



        <main data-scroll-root data-no-bounce={isMapHeroPage ? "" : undefined} className={`app-surface flex-1 min-h-0 ${isMapHeroPage ? "flex flex-col overflow-hidden" : "overflow-auto scroll-bounce scroll-room"}`}>

          {isMapHeroPage ? (
            // Home and Live Map fill this flex column. h-full here resolved to 0 on
            // iPhone Safari and clipped the dashboard. The fade motion also leaves a
            // CSS transform, which stops Mapbox tiles painting on iOS.
            <div key={location.pathname} data-testid="map-hero-frame" className="flex min-h-0 flex-1 flex-col">
              <JobLocationShare />
              <div className="flex min-h-0 flex-1 flex-col">
                <ContractGate><Outlet /></ContractGate>
              </div>
            </div>
          ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              // min-h-full so long content grows this box and main's bottom padding
              // (bottom nav + safe area) lands BELOW the last item instead of under it.
              className="min-h-full"
              // Fade only (Johan 23 Oct): a sideways slide made every page jump left/right on phones.
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              <JobLocationShare /><ContractGate><Outlet /></ContractGate>
              <div className="fl-scroll-footer lg:hidden">
                <Footer />
              </div>
            </motion.div>
          </AnimatePresence>
          )}
        </main>

        {/* Desktop keeps the fixed grey Samsung footer. Phones scroll it with the page. */}
        <div className="hidden lg:block">
          <Footer />
          <VanDriveBy />
        </div>
        <BottomNavC onOpenMenu={() => setMobileMenuOpen(true)} />
      </div>
  );

  return (
    <div className="app-surface flex h-screen h-[100dvh] flex-col overflow-hidden">
        {/* v8 layout: the sidebar runs the full height (its 64px logo band is the top-left of an L-shape) and the header sits over the content column only. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {sidebarEl}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <NewAdminHeader v7={v7Shell} isHome={location.pathname === "/admin"} pageTitle={pageTitle} onMenu={() => setMobileMenuOpen(true)} onSearch={() => setSearchOpen(true)} onCreateLead={() => setShowCreateLead(true)} resolvedTheme={resolvedTheme} toggleTheme={toggleTheme} onHome={() => setMobileMenuOpen(false)} />
            {column}
          </div>
        </div>

      <CreateLeadDialog open={showCreateLead} onOpenChange={setShowCreateLead} />
      <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      <NLCommandBar open={assistantOpen} onOpenChange={setAssistantOpen} initialMode={assistantMode} />

      {currentUserId && <WelcomeTourDialog userId={currentUserId} />}

    </div>
  );
};

export default AdminLayout;
