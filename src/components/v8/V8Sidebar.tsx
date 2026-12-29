import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { computeSidebarSpotlight, type SidebarSpotlightGeometry } from "@/lib/navMotion";
import { useBotProposalCount } from "@/hooks/useBotProposalCount";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Home, KanbanSquare, CalendarDays, Users, Wallet, Briefcase, MoreHorizontal, Bell, Plus, LogOut, X, ChevronDown,
  MapPin, PenLine, HelpCircle, Settings, BookOpen, FileText, Inbox, Phone, BarChart3, ShoppingBag, Package, Building2, Tag, Upload,
  PanelLeftClose, PanelLeftOpen, Search,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNavCollapsed } from "./useNavCollapsed";
import { cn } from "@/lib/utils";
import { useRole } from "@/hooks/useRole";
import { useSalesRep } from "@/hooks/useSalesRep";
import { useIsMainCompany } from "@/hooks/useIsMainCompany";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useSignedInIdentity } from "@/hooks/useSignedInIdentity";
import { usePlatformOwner } from "@/components/RequirePlatformOwner";
import { useNewUncontactedLeads, INBOX_ROUTE } from "@/hooks/useLeadInbox";
import { newLeadsButtonTitle } from "@/lib/newUncontactedLead";
import { useLeadSla, useNow } from "@/hooks/useLeadSla";
import { usePendingApplicants } from "@/hooks/usePendingApplicants";
import { inboxTone } from "@/lib/leadClock";
import { span as hm } from "@/lib/leadFlow";
import logoWhite from "@/assets/fieldlynk-logo-white.png";
import { useInvoiceDue } from "@/hooks/useInvoiceDue";
import { randShort } from "@/lib/invoiceDue";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useAdminHomeFigures } from "@/components/v8/AdminHomeFigures";
import { countsFor } from "@/components/v8/roleHome/data";
import logoCard from "@/assets/fieldlynk-logo-card.png";
import { v8RoleOf, v8Primary, v8More, v8Me, v8IsActive, type V8Role } from "./v8Nav";
import { useCashHealthEnabled } from "@/hooks/useCashHealth";
import "./v8.css";
import { V8PinnedGroup } from "./V8PinnedGroup";
import { useIsSalaried } from "@/hooks/usePayType";
import GoalMiniCard from "@/components/dashboard/frosted/GoalMiniCard";
import CommissionQuickView from "@/components/schedule/CommissionQuickView";
import InitialsAvatar from "@/components/shared/InitialsAvatar";
import { HomeLogoLink } from "@/components/shared/HomeLogoLink";
import { initialsFromName } from "@/lib/initialsAvatar";
import "@/components/schedule/repSchedule.css";

export const V8_ICONS: Record<string, React.ElementType> = {
  home: Home, pipeline: KanbanSquare, calendar: CalendarDays, users: Users, wallet: Wallet, briefcase: Briefcase, pin: MapPin,
  pen: PenLine, bell: Bell, help: HelpCircle, settings: Settings, book: BookOpen, file: FileText, inbox: Inbox, phone: Phone,
  chart: BarChart3, bag: ShoppingBag, box: Package, building: Building2, tag: Tag, upload: Upload,
};

export function useV8Role(): V8Role {
  const { isAdmin, isDispatcher, isFieldAgent } = useRole();
  const { isSalesRep } = useSalesRep();
  const { isMain } = useIsMainCompany();
  const { isPlatformOwner } = usePlatformOwner();
  const role = v8RoleOf({ isAdmin, isDispatcher, isFieldAgent, isSalesRep, isMainCo: !!isMain });
  // Platform pages only for the platform owner on the main company.
  return role === "admin" && !isPlatformOwner ? "owner" : role;
}

const OPEN_KEY = "v8.nav.open";
function readOpen(): Record<string, boolean> { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || "{}"); } catch { return {}; } }
function writeOpen(v: Record<string, boolean>) { try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch { /* private mode */ } }

interface Props {
  onCreateLead: () => void;
  onSignOut: () => void;
  onSearch?: () => void;
  pendingRequestsCount?: number;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

/** Field Lynk v8 Simple sidebar ("New" layout). Classic stays one click away via the layout toggle. */
// Desktop/tablet sidebar search stays off (Johan 14 Dec 06:56). Header Search and Ctrl/Cmd+K stay from md up.
// Phones hide the header Search button (Johan 21 Dec 2026); the More drawer keeps a Search row so the phone still has a way in.
export default function V8Sidebar({ onCreateLead, onSignOut, onSearch, mobileOpen, onMobileClose }: Props) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const role = useV8Role();
  const { settings } = useCompanySettings();
  const identity = useSignedInIdentity();
  const { count: inboxCount, leads } = useNewUncontactedLeads();
  const { sla } = useLeadSla();
  const now = useNow();
  const { count: pending } = usePendingApplicants();
  const proposals = useBotProposalCount(role === "admin" || role === "owner");
  const [moreOpen, setMoreOpen] = useState(false);
  const tech = role === "tech";
  const tone = tech ? null : inboxTone(leads as any[], Math.floor(now / 30_000) * 30_000, sla);
  const salary = useIsSalaried();
  const cashHealth = useCashHealthEnabled();
  // Declare isAdmin before the Stock filter. filter() reads it immediately; a later const is still in the temporal dead zone and iOS WebKit throws "Cannot access '$' before initialization", which the app error screen treats as the app not opening.
  const { isAdmin } = useRole();
  const primary = v8Primary(role, { salary }).filter((l) => l.label !== "Stock" || isAdmin);
  const { summary: due } = useInvoiceDue();
  const { companyId } = useUserCompanyId();
  const figures = useAdminHomeFigures(companyId);
  const waitingCount = countsFor(companyId, figures.source)?.waiting.count || 0;
  const mgmt = role === "admin" || role === "owner";
  const more = v8More(role, { cashHealth: cashHealth.enabled && mgmt && isAdmin, manager: mgmt && !isAdmin });
  const me = mgmt ? v8Me(role) : [];
  const [meOpen, setMeOpen] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>(() => readOpen());
  const activeGroup = more.find((g) => g.links.some((l) => v8IsActive(l, pathname, search)))?.title;
  useEffect(() => { if (activeGroup && !open[activeGroup]) setOpen((o) => ({ ...o, [activeGroup]: true })); }, [activeGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (t: string) => setOpen((o) => { const n = { ...o, [t]: !o[t] }; writeOpen(n); return n; });
  const moreActive = more.some((g) => g.links.some((l) => v8IsActive(l, pathname, search))) && !primary.some((l) => v8IsActive(l, pathname, search));
  const go = (p: string) => { navigate(p); onMobileClose?.(); };
  const initials = initialsFromName(identity?.name);
  const company = settings?.company_name?.trim() || "My Company";

  const [collapsed, setCollapsed] = useNavCollapsed();
  const [fly, setFly] = useState<"more" | "me" | null>(null);
  const toggleRail = (next: boolean) => {
    setFly(null);
    setCollapsed(next);
    // The toggle button is re-created in the other layout, so hand keyboard focus to the new one.
    requestAnimationFrame(() => document.querySelector<HTMLElement>("#v8-sidebar [data-nav-toggle]")?.focus());
  };
  const overdue = !tech && due.overdue.count > 0 ? due.overdue : null;
  const leadMenu = role === "sales" ? "Pipeline" : "Jobs";
  const menuCount = (label: string, path: string) => {
    if (!tech && label === leadMenu && inboxCount > 0) return { n: inboxCount, testId: "v8-jobs-leads", title: `${inboxCount} new lead${inboxCount === 1 ? "" : "s"}` };
    if (!tech && path === "/admin/invoices" && waitingCount > 0) return { n: waitingCount, testId: "v8-invoices-waiting", title: `${waitingCount} invoice${waitingCount === 1 ? "" : "s"} to send` };
    return null;
  };
  const overdueText = overdue ? `${overdue.count} · ${randShort(overdue.amount)} overdue` : "";
  const leadsLabel = tone && tone.oldestMs > 0 ? `${newLeadsButtonTitle(inboxCount)}, oldest ${hm(tone.oldestMs)}` : newLeadsButtonTitle(inboxCount);
  const roleLabel = { admin: "Owner · admin", owner: "Company owner", sales: "Sales", tech: "Technician" }[role];
  // Subtle fade at the bottom of the nav list while more items sit below the visible cut.
  const navRef = useRef<HTMLElement | null>(null);
  const railNavRef = useRef<HTMLElement | null>(null);
  const [navMore, setNavMore] = useState(false);
  const [spot, setSpot] = useState<SidebarSpotlightGeometry>({ visible: false, top: 0, height: 0 });
  const [railSpot, setRailSpot] = useState<SidebarSpotlightGeometry>({ visible: false, top: 0, height: 0 });
  const syncSpotlight = () => {
    const n = navRef.current;
    if (n) {
      const activeEl = n.querySelector<HTMLElement>(".v8-nav.is-active, .v8-sub.is-active, .v8-group.has-active");
      const next = computeSidebarSpotlight(n.getBoundingClientRect(), activeEl ? activeEl.getBoundingClientRect() : null, n.scrollTop);
      setSpot((prev) => (prev.visible === next.visible && prev.top === next.top && prev.height === next.height ? prev : next));
    }
    const r = railNavRef.current;
    if (r) {
      const activeRail = r.querySelector<HTMLElement>(".v8-rail-item.is-active");
      const next = computeSidebarSpotlight(r.getBoundingClientRect(), activeRail ? activeRail.getBoundingClientRect() : null, r.scrollTop);
      setRailSpot((prev) => (prev.visible === next.visible && prev.top === next.top && prev.height === next.height ? prev : next));
    }
  };
  useLayoutEffect(() => {
    syncSpotlight();
  }, [pathname, search, collapsed, open, role]);
  const checkNav = () => { const n = navRef.current; if (n) setNavMore(n.scrollHeight - n.scrollTop - n.clientHeight > 2); syncSpotlight(); };
  useEffect(() => {
    checkNav();
    const n = navRef.current; if (!n || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(checkNav); ro.observe(n); for (const c of Array.from(n.children)) ro.observe(c);
    return () => ro.disconnect();
  });
  const createLead = () => { setFly(null); onCreateLead(); onMobileClose?.(); };

  /** New-leads button + Create lead (+): the same two doors in the drawer and the expanded sidebar. */
  const leadsRow = tech ? (
    <button type="button" className="v8-leads tone-blue" onClick={() => go("/admin/my-jobs")}><Briefcase className="h-4 w-4" />Job offers</button>
  ) : (
    <div className="flex gap-1.5">
      <button type="button" onClick={() => go(INBOX_ROUTE)} data-tone={tone?.tone ?? "none"} data-testid="v8-new-leads"
        className={cn("v8-leads flex-1", tone ? `tone-${tone.tone}` : "tone-blue")}>
        <Bell className="h-4 w-4 shrink-0" />
        <span className="flex min-w-0 flex-col items-start leading-tight">
          <span>{newLeadsButtonTitle(inboxCount)}</span>
          {tone && tone.oldestMs > 0 && <span className="text-xs opacity-90">{tone.tone === "red" ? "! " : ""}oldest {hm(tone.oldestMs)}</span>}
          {tone?.tone === "grey" && <span className="text-xs opacity-90">Starts {sla.open}</span>}
        </span>
      </button>
      <button type="button" data-testid="v8-create-lead" className="v8-leads tone-blue w-10 justify-center px-0" onClick={createLead} aria-label="Create lead"><Plus className="h-4 w-4" /></button>
    </div>
  );

  const meLinks = mgmt && (meOpen || me.some((l) => v8IsActive(l, pathname, search))) && (
    <div className="mt-1" data-testid="v8-me">{me.map((l) => { const Icon = V8_ICONS[l.icon] ?? FileText; const active = v8IsActive(l, pathname, search); return <button key={l.path} type="button" onClick={() => go(l.path)} className={cn("v8-sub", active && "is-active")}><Icon className="h-4 w-4" />{l.label}</button>; })}</div>
  );

  /** One body for the phone drawer ("drawer", the layout as before) and the desktop/tablet sidebar ("expanded", Option A). */
  const renderBody = (variant: "drawer" | "expanded") => {
    const exp = variant === "expanded";
    return (
    <div className="v8-side flex h-full flex-col" data-testid="v8-sidebar" data-role={role} data-variant={variant}>
      {exp ? (
        <div className="v8-band" data-testid="v8-logo-band">
          <HomeLogoLink data-testid="v8-home-logo" className="min-w-0 flex-1" onNavigate={() => onMobileClose?.()}>
            <img src={logoWhite} alt="0800-BE-COOL! AC Super Service" className="v8-band-logo" />
          </HomeLogoLink>
          <button type="button" data-nav-toggle data-testid="v8-nav-collapse" onClick={() => toggleRail(true)} aria-label="Collapse menu" aria-expanded={true} aria-controls="v8-sidebar" title="Collapse menu" className="v8-rail-toggle">
            <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      ) : (
      <div className="px-3 pt-2.5">
        <div className="v8-halo-mark" data-testid="v8-halo-mark">
          <div className="v8-mark">Field Lynk</div>
          <div className="v8-mark-sync">SYNC</div>
        </div>
        <HomeLogoLink data-testid="v8-home-logo" className="w-full max-w-[170px]" onNavigate={() => onMobileClose?.()}>
          <img src={logoWhite} alt="0800-BE-COOL! AC Super Service" className="v8-logo-dark w-full max-w-[170px] h-auto" />
          <img src={logoCard} alt="0800-BE-COOL! AC Super Service" className="v8-logo-light w-full max-w-[170px] h-auto rounded-xl" />
        </HomeLogoLink>
        <div className="mt-1.5 truncate text-sm font-bold" data-testid="v8-company">{company}</div>
        <button type="button" disabled={!mgmt} onClick={() => setMeOpen((v) => !v)} aria-expanded={mgmt ? meOpen : undefined} data-testid="v8-namecard" className="v8-user mt-1.5 flex w-full items-center gap-2 rounded-xl p-1.5 text-left">
          <InitialsAvatar name={identity?.name} size={44} status="online" className="v8-av" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{identity?.name || ""}</div>
            <div className="truncate text-xs opacity-70">{roleLabel}</div>
          </div>
        {mgmt && <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", meOpen && "rotate-180")} />}</button>
        {meLinks}
      </div>
      )}

      <nav id={exp ? "v8-sidebar-nav" : undefined} ref={exp ? navRef : undefined} onScroll={exp ? checkNav : undefined} data-more={exp && navMore ? "true" : undefined} className={cn("flex-1 overflow-y-auto px-2", exp ? "v8-navlist mt-2" : "mt-[13px]")} aria-label="Main">
        {exp && spot.visible && (
          <span aria-hidden="true" data-testid="v8-nav-spotlight" className="fl-nav-spotlight" style={{ transform: `translate3d(0, ${spot.top}px, 0)`, height: `${spot.height}px` }} />
        )}
        {!exp && onSearch && (
          <button type="button" data-testid="v8-drawer-search" className="v8-nav" onClick={() => { onSearch(); onMobileClose?.(); }}>
            <Search className="h-4 w-4" /><span className="v8-nav-label">Search</span>
          </button>
        )}
        {primary.map((l) => {
          const Icon = V8_ICONS[l.icon] ?? Home;
          const active = v8IsActive(l, pathname, search);
          return (
            <div key={l.label}>
            <button type="button" onClick={() => go(l.path)} className={cn("v8-nav", active && "is-active")} style={l.path === "/admin/map" ? { fontWeight: 800 } : undefined} data-testid={l.path === "/admin/map" ? "v8-live-map" : undefined} aria-current={active ? "page" : undefined}>
              <Icon className="h-4 w-4" /><span className="v8-nav-label">{l.label}</span>
              {(() => { const badge = menuCount(l.label, l.path); return badge ? <span className="v8-dot ml-auto" data-testid={badge.testId} title={badge.title} aria-label={badge.title}>{badge.n}</span> : null; })()}
              {l.path === "/admin/invoices" && overdue && (
                <span className={cn("v8-overdue", waitingCount > 0 ? "" : "ml-auto")} data-testid="v8-invoices-overdue" title={overdueText} aria-label={overdueText}><span className="text-xs">{overdue.count}</span><span aria-hidden="true">·</span><span className="v8-overdue-amt">{randShort(overdue.amount)}</span><span className="v8-overdue-word">overdue</span></span>)}
            </button>
            {exp && l.path === "/admin/commissions" && !tech && <CommissionQuickView />}
            </div>
          );
        })}
        {exp && <div className="v8-divider" role="separator" aria-hidden="true" />}
        {exp && mgmt && <div className="v8-more-label">More</div>}
        {mgmt ? (
          <div className="v8-groups space-y-0 pb-1" data-testid="v8-groups">
            {more.map((g) => {
              const isOpen = !!open[g.title];
              const hasActive = g.title === activeGroup;
              return (
                <div key={g.title}>
                  <button type="button" onClick={() => toggle(g.title)} aria-expanded={isOpen} data-testid={`v8-group-${g.title}`}
                    className={cn("v8-group", hasActive && "has-active", isOpen && "is-open")}>
                    <ChevronDown className={cn("h-4 w-4 transition-transform", !isOpen && "-rotate-90")} />
                    <span className="flex-1 text-left">{g.title}</span>
                    {g.title === "Team & settings" && pending > 0 && <span className="v8-dot">{pending}</span>}
                    {g.title === "Money" && proposals > 0 && <span className="v8-dot" data-testid="v8-walda-dot">{proposals}</span>}
                  </button>
                  {isOpen && g.links.map((l) => {
                    const Icon = V8_ICONS[l.icon] ?? FileText;
                    const active = v8IsActive(l, pathname, search);
                    return (
                      <button key={g.title + l.path} type="button" onClick={() => go(l.path)} className={cn("v8-sub v8-subrow", active && "is-active")}>
                        <Icon className="h-4 w-4" />{l.label}
                        {l.path === "/admin/walda-approvals" && proposals > 0 && <span className="v8-dot ml-auto">{proposals}</span>}
                        {(() => { const badge = menuCount(l.label, l.path); return badge ? <span className="v8-dot ml-auto" data-testid={badge.testId} title={badge.title} aria-label={badge.title}>{badge.n}</span> : null; })()}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : (<>
        <button type="button" onClick={() => setMoreOpen((v) => !v)} className={cn("v8-nav", moreActive && "is-active")} aria-expanded={moreOpen} data-testid="v8-more">
          <MoreHorizontal className="h-4 w-4" />More
          {pending + proposals > 0 && role !== "sales" && <span className="v8-dot ml-auto">{pending + proposals}</span>}
          <ChevronDown className={cn("h-4 w-4 transition-transform", pending > 0 ? "ml-1" : "ml-auto", moreOpen && "rotate-180")} />
        </button>
        {(moreOpen || moreActive) && (
          <div className="v8-more mt-0 space-y-1 pb-1">
            {more.map((g) => (
              <div key={g.title}>
                <div className="v8-eyebrow px-3 pt-1.5 pb-0.5">{g.title}</div>
                {g.links.map((l) => {
                  const Icon = V8_ICONS[l.icon] ?? FileText;
                  const active = v8IsActive(l, pathname, search);
                  return (
                    <button key={g.title + l.path} type="button" onClick={() => go(l.path)} className={cn("v8-sub v8-subrow", active && "is-active")}>
                      <Icon className="h-4 w-4" />{l.label}
                      {(() => { const badge = menuCount(l.label, l.path); return badge ? <span className="v8-dot ml-auto" data-testid={badge.testId} title={badge.title} aria-label={badge.title}>{badge.n}</span> : null; })()}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        </>)}
        {!tech && <V8PinnedGroup go={go} pathname={pathname} />}
      </nav>

      {exp ? (
      <div className="v8-foot space-y-1 px-3 pb-3 pt-2" data-testid="v8-foot">
        {(mgmt || role === "sales") && <GoalMiniCard />}
        {leadsRow}
        {meLinks}
        <div className="flex items-center gap-1.5">
          <button type="button" disabled={!mgmt} onClick={() => setMeOpen((v) => !v)} aria-expanded={mgmt ? meOpen : undefined} data-testid="v8-namecard" className="v8-user flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1.5 text-left">
            <InitialsAvatar name={identity?.name} size={44} status="online" className="v8-av" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold" title={roleLabel}>{identity?.name || ""}</div>
              <div className="truncate text-xs opacity-70" data-testid="v8-company">{company}</div>
            </div>
            {mgmt && <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", !meOpen && "rotate-180")} />}
          </button>
          <button type="button" onClick={onSignOut} className="v8-icon-btn" title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
      ) : (
      <div className="space-y-1 px-3 pb-2 pt-1">
        {leadsRow}
        <button type="button" onClick={onSignOut} className="v8-sub"><LogOut className="h-4 w-4" />Sign out</button>
      </div>
      )}
    </div>
    );
  };

  /** Option B rail (88px): icon over label, 72px rows. More and the account menu open as a flyout beside the rail. */
  const railBody = (
    <div className="v8-side v8-rail flex h-full flex-col" data-testid="v8-sidebar" data-role={role} data-variant="rail">
      <div className="v8-band v8-band-rail">
        <button type="button" data-nav-toggle data-testid="v8-nav-expand" onClick={() => toggleRail(false)} aria-label="Expand menu" aria-expanded={false} aria-controls="v8-sidebar" title="Expand menu" className="v8-rail-toggle">
          <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <nav id="v8-sidebar-nav" ref={railNavRef} className="v8-railnav flex-1" aria-label="Main">
        {railSpot.visible && (
          <span aria-hidden="true" data-testid="v8-nav-spotlight" className="fl-nav-spotlight" style={{ transform: `translate3d(0, ${railSpot.top}px, 0)`, height: `${railSpot.height}px` }} />
        )}
        {primary.map((l) => {
          const Icon = V8_ICONS[l.icon] ?? Home;
          const active = v8IsActive(l, pathname, search);
          const showOverdue = overdue && l.path === "/admin/invoices";
          const badge = menuCount(l.label, l.path);
          return (
            <button key={l.label} type="button" onClick={() => go(l.path)} className={cn("v8-rail-item", active && "is-active")} aria-current={active ? "page" : undefined}
              aria-label={showOverdue ? `${l.label}, ${overdueText}` : badge ? `${l.label}, ${badge.title}` : undefined} title={showOverdue ? overdueText : badge ? badge.title : l.label}
              data-testid={l.path === "/admin/map" ? "v8-live-map" : undefined}>
              <span className="relative inline-flex"><Icon className="h-6 w-6" aria-hidden="true" />{showOverdue && <span className="v8-overdue v8-overdue-dot" data-testid="v8-invoices-overdue" aria-hidden="true">{overdue.count}</span>}{!showOverdue && badge && <span className="v8-dot v8-overdue-dot" data-testid={badge.testId} aria-hidden="true">{badge.n}</span>}</span>
              <span className="v8-rail-label">{l.label}</span>
            </button>
          );
        })}
        <Popover modal open={fly === "more"} onOpenChange={(o) => setFly(o ? "more" : null)}>
          <PopoverTrigger asChild>
            <button type="button" className={cn("v8-rail-item", moreActive && "is-active")} data-testid="v8-more" aria-haspopup="dialog" aria-expanded={fly === "more"} aria-label={pending + proposals > 0 && role !== "sales" ? `More, ${pending + proposals} waiting` : "More"}>
              <span className="relative inline-flex"><MoreHorizontal className="h-6 w-6" aria-hidden="true" />{pending + proposals > 0 && role !== "sales" && <span className="v8-dot v8-overdue-dot" style={{ background: "#F97316" }} aria-hidden="true">{pending + proposals}</span>}</span>
              <span className="v8-rail-label">More</span>
            </button>
          </PopoverTrigger>
          <PopoverContent side="right" align="end" sideOffset={12} collisionPadding={16} aria-label="More menu" data-testid="v8-flyout-more" className="v8-flyout">
            <div className="v8-flyout-grid" style={{ gridTemplateColumns: more.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr" }}>
              {more.map((g) => (
                <div key={g.title}>
                  <div className="v8-flyout-title">{g.title}</div>
                  {g.links.map((l) => {
                    const Icon = V8_ICONS[l.icon] ?? FileText;
                    const active = v8IsActive(l, pathname, search);
                    return (
                      <button key={g.title + l.path} type="button" onClick={() => { setFly(null); go(l.path); }} className={cn("v8-flyout-link", active && "is-active")} aria-current={active ? "page" : undefined}>
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{l.label}</span>
                        {l.path === "/admin/walda-approvals" && proposals > 0 && <span className="v8-dot ml-auto">{proposals}</span>}
                        {(() => { const badge = menuCount(l.label, l.path); return badge ? <span className="v8-dot ml-auto" data-testid={badge.testId} title={badge.title} aria-label={badge.title}>{badge.n}</span> : null; })()}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </nav>
      <div className="v8-railfoot" data-testid="v8-railfoot">
        {tech ? (
          <button type="button" className="v8-leads tone-blue v8-rail-btn" onClick={() => go("/admin/my-jobs")} title="Job offers" aria-label="Job offers"><Briefcase className="h-5 w-5" /></button>
        ) : (<>
          <button type="button" onClick={() => go(INBOX_ROUTE)} data-tone={tone?.tone ?? "none"} data-testid="v8-new-leads" title={leadsLabel} aria-label={leadsLabel}
            className={cn("v8-leads v8-rail-btn relative", tone ? `tone-${tone.tone}` : "tone-blue")}>
            <Bell className="h-5 w-5" aria-hidden="true" />
            {inboxCount > 0 && <span className="v8-dot v8-overdue-dot" aria-hidden="true">{inboxCount}</span>}
          </button>
          <button type="button" data-testid="v8-create-lead" className="v8-leads tone-blue v8-rail-btn" onClick={createLead} aria-label="Create lead"><Plus className="h-5 w-5" aria-hidden="true" /></button>
        </>)}
        <Popover modal open={fly === "me"} onOpenChange={(o) => setFly(o ? "me" : null)}>
          <PopoverTrigger asChild>
            <button type="button" data-testid="v8-namecard" className="v8-av v8-rail-avatar" aria-haspopup="dialog" aria-expanded={fly === "me"} aria-label={`${identity?.name || "Account"} – account menu` } title={identity?.name || "Account"}><InitialsAvatar name={identity?.name} size={44} status="online" /></button>
          </PopoverTrigger>
          <PopoverContent side="right" align="end" sideOffset={12} collisionPadding={16} aria-label="Account menu" data-testid="v8-flyout-me" className="v8-flyout v8-flyout-narrow">
            <div className="px-2 pb-2">
              <div className="truncate text-sm font-semibold">{identity?.name || ""}</div>
              <div className="truncate text-xs text-muted-foreground" data-testid="v8-company">{company} · {roleLabel}</div>
            </div>
            {me.map((l) => { const Icon = V8_ICONS[l.icon] ?? FileText; const active = v8IsActive(l, pathname, search); return <button key={l.path} type="button" onClick={() => { setFly(null); go(l.path); }} className={cn("v8-flyout-link", active && "is-active")}><Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{l.label}</span></button>; })}
            <button type="button" onClick={() => { setFly(null); onSignOut(); }} className="v8-flyout-link"><LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />Sign out</button>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );

  return (
    <>
      <aside id="v8-sidebar" className={cn("v8-richer-halo hidden lg:block h-full shrink-0", collapsed ? "w-[88px]" : "w-[240px]")} data-testid="v8-sidebar-halo" data-collapsed={collapsed ? "true" : "false"}>
        {collapsed ? railBody : renderBody("expanded")}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/35" onClick={onMobileClose} />
          <div className="v8-drawer absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-2xl" style={{ paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
            <button type="button" style={{ top: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }} className="absolute right-2 rounded-full p-2" onClick={onMobileClose} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {renderBody("drawer")}
          </div>
        </div>
      )}
    </>
  );
}
