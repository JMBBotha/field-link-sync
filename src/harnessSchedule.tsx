import "./index.css";
import "@/components/v8/v8.css";
import "@/components/schedule/repSchedule.css";
import "@/components/v8/roleHome/roleHome.css";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import AdminRepSchedulePage, { type ScheduleFixture } from "@/pages/admin/AdminRepSchedulePage";
import AdminCommissionsPage from "@/pages/admin/AdminCommissionsPage";
import CommissionQuickView from "@/components/schedule/CommissionQuickView";
import Footer from "@/components/Footer";
import logoWhite from "@/assets/fieldlynk-logo-white.png";
import { TechHomeScreen } from "@/components/v8/roleHome/screens";
import { toVisit, type ScheduleRep } from "@/lib/repSchedule";
import type { CommissionRollup } from "@/lib/repCommission";

const params = new URLSearchParams(location.search);
const shot = params.get("shot") || "after-desktop";
const dark = params.get("theme") === "dark";
if (dark) document.documentElement.classList.add("dark");
else document.documentElement.classList.remove("dark");

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, enabled: false } } });

const reps: ScheduleRep[] = [
  { id: "thabo", name: "Thabo Mokoena", lane: "sales", title: "Site Visit Rep · North" },
  { id: "pieter", name: "Pieter van der Merwe", lane: "sales", title: "Lead Installer · South" },
  { id: "kyle", name: "Kyle Naidoo", lane: "service", title: "Service Tech · East" },
];

const visits = [
  toVisit({ key: "v1", scheduleId: "s1", leadId: "l1", agentId: "thabo", date: "2026-12-21", start: "08:30", end: "09:30", status: "completed", customerName: "J. Pretorius", address: "1 Main, Centurion", serviceType: "Site visit" }),
  toVisit({ key: "v2", scheduleId: "s2", leadId: "l2", agentId: "kyle", date: "2026-12-21", start: "11:00", end: "12:15", status: "completed", customerName: "K. Pillay", address: "8 Beach, Umhlanga", serviceType: "Annual service" }),
  toVisit({ key: "v3", scheduleId: "s3", leadId: "l3", jobId: "j3", agentId: "pieter", date: "2026-12-22", start: "09:00", end: "11:30", status: "scheduled", customerName: "M. Dlamini", address: "4 Oak, Sandton", jobType: "installation" }),
  toVisit({ key: "v4", scheduleId: "s4", leadId: "l4", agentId: "pieter", date: "2026-12-22", start: "12:15", end: "13:30", status: "accepted", customerName: "A. van Wyk", address: "9 Vine, Stellenbosch", serviceType: "Site visit" }),
  toVisit({ key: "v5", scheduleId: "s5", leadId: "l5", agentId: "thabo", date: "2026-12-23", start: "09:00", end: "11:00", status: "in_progress", customerName: "R. Botha (Sample)", address: "Sample address, Somerset West", notes: "Sample Home — 18 000 BTU Sizing", serviceType: "Site visit" }),
  toVisit({ key: "v6", scheduleId: "s6", leadId: "l6", agentId: "kyle", date: "2026-12-23", start: "12:00", end: "13:15", status: "accepted", customerName: "S. Mahlangu", address: "2 River, Bloemfontein", serviceType: "Service" }),
  toVisit({ key: "v7", scheduleId: "s7", leadId: "l7", agentId: "thabo", date: "2026-12-24", start: "08:00", end: "08:45", status: "completed", customerName: "J. Pretorius", address: "1 Main, Centurion", serviceType: "Site visit" }),
  toVisit({ key: "v8", scheduleId: "s8", leadId: "l8", agentId: "thabo", date: "2026-12-24", start: "09:00", end: "11:00", status: "in_progress", customerName: "R. Botha (Sample)", address: "Sample address, Somerset West", notes: "Sample Home — 18 000 BTU Sizing", serviceType: "Site visit" }),
  toVisit({ key: "v9", scheduleId: "s9", leadId: "l9", agentId: "thabo", date: "2026-12-24", start: "11:30", end: "12:30", status: "accepted", customerName: "K. Pillay", address: "8 Beach, Umhlanga", serviceType: "Service" }),
  toVisit({ key: "v10", scheduleId: "s10", leadId: "l10", jobId: "j10", agentId: "thabo", date: "2026-12-24", start: "13:00", end: "14:30", status: "scheduled", customerName: "M. Dlamini", address: "4 Oak, Sandton", jobType: "installation" }),
  toVisit({ key: "v11", scheduleId: "s11", leadId: "l11", agentId: "kyle", date: "2026-12-26", start: "13:00", end: "14:00", status: "accepted", customerName: "P. Govender", address: "5 Surf, Ballito", serviceType: "Service" }),
  toVisit({ key: "v12", scheduleId: "s12", leadId: "l12", jobId: "j12", agentId: "pieter", date: "2026-12-27", start: "09:00", end: "11:30", status: "scheduled", customerName: "D. Fourie", address: "7 Bay, Gqeberha", jobType: "installation" }),
  toVisit({ key: "v13", scheduleId: "s13", leadId: "l13", agentId: "thabo", date: "2026-12-27", start: "12:15", end: "13:30", status: "accepted", customerName: "T. Nkosi", address: "3 Hill, Centurion", serviceType: "Site visit" }),
];

const commission: CommissionRollup = { payable: 12450, pending: 4800, accepted: 9, quoted: 14, acceptedLabel: "9 / 14" };
const byRep: Record<string, CommissionRollup> = {
  thabo: commission,
  pieter: { payable: 3200, pending: 900, accepted: 3, quoted: 5, acceptedLabel: "3 / 5" },
  kyle: { payable: 0, pending: 0, accepted: 0, quoted: 0, acceptedLabel: "0 / 0" },
};

const fixture: ScheduleFixture = {
  today: "2026-12-24",
  role: "admin",
  userId: "johan",
  userName: "Johan",
  reps,
  visits,
  commission,
  commissionByRep: byRep,
  forceDesktop: shot.includes("desktop") || shot.includes("tablet"),
  forceMobile: shot.includes("phone") || shot.includes("mobile"),
  selectedRepId: "thabo",
  openVisitKey: "v8",
};

function Shell({ children, commissions }: { children: ReactNode; commissions?: boolean }) {
  const nav = ["Home", "Clients", "Jobs", "Schedule", "Quotes", "Invoices", "Commissions", "Stock"];
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#D6DEE5] dark:bg-[#0B1626]">
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[240px] shrink-0 flex-col bg-[#136386] text-white lg:flex dark:bg-[#2B3138]" data-testid="harness-sidebar">
          <div className="border-b border-white/10 px-4 py-3 text-center" data-testid="harness-logo-band">
            <img src={logoWhite} alt="0800-BE-COOL! AC Super Service" className="mx-auto h-10 w-auto" />
            <div className="mt-1 text-caption text-white/70">Massair CT (Pty) Ltd</div>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
            {nav.map((label) => (
              <div key={label}>
                <div className={`rounded-xl px-3 py-2 text-sm ${(!commissions && label === "Schedule") || (commissions && label === "Commissions") ? "bg-[#105674] shadow-[inset_4px_0_0_#F5C400]" : "text-white/90"}`}>{label}</div>
                {label === "Commissions" && <CommissionQuickView fixture={commission} />}
              </div>
            ))}
          </nav>
          <div className="px-3 pb-3 text-xs text-white/70">Johan · Admin</div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center gap-3 bg-[#136386] px-4 text-white dark:bg-[#2B3138]">
            <div className="hidden h-9 max-w-md flex-1 items-center rounded-full bg-white/15 px-4 text-sm lg:flex">Search… <kbd className="ml-auto text-xs">⌘K</kbd></div>
            <span className="ml-auto text-sm">Hot lead · R. Botha (Sample) waiting</span>
          </header>
          <main className="min-h-0 flex-1 overflow-auto pb-12">{children}</main>
          <Footer />
        </div>
      </div>
    </div>
  );
}

function BeforeDesktop() {
  return (
    <Shell>
      <div className="p-6" data-testid="schedule-before">
        <h1 className="text-2xl font-bold">Jobs</h1>
        <p className="mt-2 text-sm text-muted-foreground">Before this preview, /admin/schedule redirected to Jobs → Dispatch · Calendar. Sales reps used My visits and My appointments. There was no top-level Commissions item and no sidebar Payable / Pending card.</p>
        <div className="mt-4 rounded-2xl border bg-white p-4 dark:bg-[#122238]">
          <b>Dispatch · Calendar</b>
          <p className="mt-2 text-sm">Week of 21–27 Dec 2026 · office dispatch board</p>
        </div>
      </div>
    </Shell>
  );
}

function BeforePhone() {
  return (
    <div className="min-h-screen bg-[#EEF2F5] p-4" data-testid="schedule-before-phone">
      <h1 className="text-xl font-bold">My visits</h1>
      <p className="mt-2 text-sm text-muted-foreground">Before this preview, a salesperson’s phone Schedule link opened My appointments / My visits, without the 5-day strip or commission bar.</p>
      <div className="mt-3 rounded-2xl border bg-white p-3">Upcoming · R. Botha (Sample) · Somerset West</div>
    </div>
  );
}

function TechPhone() {
  return (
    <div className="min-h-screen bg-[#EEF3F8]" data-testid="tech-field-today">
      <header className="bg-[#136386] px-4 py-3 text-white">Field Lynk · Today</header>
      <div className="p-3">
        <TechHomeScreen
          eyebrow="Thursday 24 Dec"
          title="Today"
          jobs={[
            { id: "j1", href: "/field/jobs/j1", time: "08:00", type: "Install", area: "Sandton", client: "M. Dlamini", check: null },
            { id: "j2", href: "/field/jobs/j2", time: "13:00", type: "Service", area: "Umhlanga", client: "K. Pillay", check: null },
          ]}
        />
      </div>
    </div>
  );
}

function App() {
  if (shot === "before-desktop") return <BeforeDesktop />;
  if (shot === "before-phone") return <BeforePhone />;
  if (shot === "tech-phone") return <TechPhone />;
  if (shot === "commissions") {
    return (
      <Shell commissions>
        <AdminCommissionsPage fixture={{ title: "Thabo Mokoena · Commission", rollup: commission }} />
      </Shell>
    );
  }
  const mobile = shot.includes("phone") || shot.includes("mobile");
  const page = <AdminRepSchedulePage fixture={{ ...fixture, forceMobile: mobile, forceDesktop: !mobile, role: mobile ? "sales" : "admin", userId: mobile ? "thabo" : "johan", userName: mobile ? "Thabo M." : "Johan" }} />;
  if (mobile) return page;
  return <Shell>{page}</Shell>;
}

createRoot(document.getElementById("root")!).render(
  <MemoryRouter>
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </MemoryRouter>,
);
