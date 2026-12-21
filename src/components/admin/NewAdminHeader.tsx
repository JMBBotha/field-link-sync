import { Menu, Sun, Moon, Sparkle, Sparkles, Plus, MoreVertical, Search } from "lucide-react";
import HeaderSearchButton, { headerSearchShortcut } from "@/components/shared/HeaderSearchButton";
import { useSignedInIdentity } from "@/hooks/useSignedInIdentity";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useNavCollapsed } from "@/components/v8/useNavCollapsed";
import NotificationBell from "@/components/notifications/NotificationBell";
import { StatusUndoButton } from "@/components/shared/StatusUndo";
import BackButton from "@/components/shared/BackButton";
import CompanyLogo from "@/components/shared/CompanyLogo";
import { V8_HEADER_LOGO_CLASS, V8_HEADER_ROW_CLASS } from "@/components/shared/v8HeaderLogo";
import IdentityBadge from "@/components/IdentityBadge";
import { openMandyVoice } from "@/lib/mandy/registry";
import { useRole } from "@/hooks/useRole";
import { useSalesRep } from "@/hooks/useSalesRep";
import { MyAvailabilitySwitch } from "@/components/availability/AvailabilitySwitch";
import { LocationShareButton } from "@/components/availability/LocationShareCard";

/** v7 header (NEW layout only; Classic keeps its own header in AdminLayout). Same actions, new arrangement:
 *  title · search (⌘K) · Ask Mandy · undo · bell · theme · who chip. "+ New" left the bar (Create lead "+" stays in the sidebar);
 *  the phone "More" menu below keeps Ask Mandy and New lead for small screens. */
export default function NewAdminHeader({ pageTitle, onMenu, onSearch, onCreateLead, resolvedTheme, toggleTheme, v7 = false, isHome = false }: {
  pageTitle: string; onMenu: () => void; onSearch: () => void; onCreateLead: () => void; resolvedTheme: string; toggleTheme: () => void;
  /** v7 frosted shell (admin, owner, sales): from lg up a compact pill search (normal size, Johan 17 Dec 23:41), round icon buttons and a profile pill. Phones keep the compact bar. */
  v7?: boolean; isHome?: boolean;
}) {
  const identity = useSignedInIdentity();
  const initials = (identity?.name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  const lg = v7 ? "lg:hidden" : "";
  const [navCollapsed] = useNavCollapsed();
  const { isAdmin, isDispatcher, isFieldAgent } = useRole();
  const { isSalesRep } = useSalesRep();
  const techOnly = isFieldAgent && !isAdmin && !isDispatcher;
  const twoRow = isSalesRep; // sales gets the availability strip on phones
  const ghost = "text-white/90 hover:bg-white/10 hover:text-white";
  return (
    <header data-testid="v7-header" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }} className="v8-bar-over-halo shrink-0 border-b z-20 v8-bar-hdr bg-[var(--brand-bar)] border-[var(--brand-bar-bd)]">
      <div className={V8_HEADER_ROW_CLASS}>
      <BackButton />
      <Button variant="ghost" size="icon" onClick={onMenu} className={`lg:hidden shrink-0 h-9 w-9 ${ghost}`} aria-label="Menu"><Menu className="h-5 w-5" /></Button>
      {/* From lg up the logo lives in the sidebar band; the header only shows it when the sidebar is collapsed to the rail. */}
      <CompanyLogo data-testid="header-logo" className={cn(V8_HEADER_LOGO_CLASS, !navCollapsed && "lg:hidden")} />
      <h1 className={cn("hidden min-[400px]:block min-w-0 truncate text-base sm:text-lg font-bold text-white")} title={typeof pageTitle === "string" ? pageTitle : undefined}>{pageTitle}</h1>


      <div className={cn("ml-auto flex items-center gap-0.5 sm:gap-1.5 shrink-0", v7 && "lg:gap-2")}>
        {v7 && (
          <button type="button" onClick={onSearch} data-testid="fd-header-search" className="fd-search hidden lg:inline-flex" aria-label={`Search (${headerSearchShortcut()})`}>
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">Search…</span><kbd>{headerSearchShortcut()}</kbd>
          </button>
        )}
        {/* Phones open Search from the hamburger drawer; tablet and desktop keep this header button. */}
        <HeaderSearchButton onSearch={onSearch} className={cn("max-md:hidden", lg)} />
        {v7 && <button type="button" onClick={() => openMandyVoice()} className="fd-ipill ai hidden lg:inline-flex" title="Ask Mandy" aria-label="Ask Mandy" data-testid="fd-ask-mandy"><Sparkles className="h-5 w-5" aria-hidden="true" /></button>}
        <Button variant="ghost" size="sm" onClick={() => openMandyVoice()} className={`hidden sm:inline-flex gap-1.5 ${ghost} ${lg}`} title="Talk to the operations assistant">
          <Sparkle className="h-4 w-4" /><span className="text-xs">Ask Mandy</span>
        </Button>
        {isSalesRep && <div className="hidden md:flex items-center gap-1"><MyAvailabilitySwitch /><LocationShareButton /></div>}
        <span className={twoRow ? "hidden md:contents" : "contents"}><StatusUndoButton /></span>
        <span className={v7 ? "fd-hdr-bell contents" : "contents"}><NotificationBell /></span>
        <Button variant="ghost" size="icon" onClick={toggleTheme} className={cn(`hidden sm:inline-flex h-9 w-9 ${ghost}`, v7 && "lg:h-11 lg:w-11 lg:rounded-full lg:border lg:border-white/10 lg:bg-white/5")} title={resolvedTheme === "light" ? "Switch to dark mode" : "Switch to light mode"}>
          {resolvedTheme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </Button>
        <span className={v7 ? "contents lg:hidden" : "contents"}><IdentityBadge /></span>
        {v7 && identity && (
          <div className="fd-user hidden lg:inline-flex" data-testid="fd-user-pill" title={`${identity.name} · ${identity.role}`}>
            <span className="fd-av" aria-hidden="true">{initials}</span>
            <span className="min-w-0"><b>{identity.name}</b><span className="fd-role">{identity.role}</span></span>
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More" data-testid="header-more" className={`sm:hidden h-9 w-8 ${ghost}`}><MoreVertical className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!techOnly && <DropdownMenuItem onClick={onCreateLead}><Plus className="mr-2 h-4 w-4" />New lead</DropdownMenuItem>}
            <DropdownMenuItem onClick={() => openMandyVoice()}><Sparkle className="mr-2 h-4 w-4" />Ask Mandy</DropdownMenuItem>
            <DropdownMenuItem onClick={toggleTheme}>
              {resolvedTheme === "light" ? <Moon className="mr-2 h-4 w-4" /> : <Sun className="mr-2 h-4 w-4" />}
              {resolvedTheme === "light" ? "Dark mode" : "Light mode"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      </div>
      {twoRow && (
        /* Phones only: second slim strip so row 1 (menu, logo, bell, avatar) never clips. */
        <div data-testid="v7-mobile-strip" className="md:hidden flex min-h-12 items-center gap-1.5 border-t border-white/15 px-2">
          <MyAvailabilitySwitch labelled className="flex-1 max-w-[260px]" />
          <LocationShareButton />
          <div className="ml-auto flex items-center gap-0.5">
            <StatusUndoButton />
          </div>
        </div>
      )}
    </header>
  );
}
