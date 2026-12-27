/**
 * Signed-out preview of Schedule, Jobs, Quotes, and Invoices list cards.
 * Uses the live components and sample names only. Nothing is read from a client record.
 *
 * Query: surface=schedule|jobs|quotes|invoices  theme=light|dark  view=desktop|phone
 */
import "./index.css";
import "@/components/v8/v8.css";
import "@/components/v8/glassDock.css";
import "@/components/dashboard/frosted/frosted.css";
import "@/components/dashboard/frosted/dixiDark.css";
import "@/components/schedule/repSchedule.css";
import "@/styles/dataBars.css";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import { cardAccent, invoicePaymentProgress, quoteStageProgress } from "@/lib/proportionalData";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import AdminRepSchedulePage, { type ScheduleFixture } from "@/pages/admin/AdminRepSchedulePage";
import JobCardsView from "@/components/jobs/calm/JobCardsView";
import ListCard from "@/components/cards/ListCard";
import StatusPill from "@/components/shared/StatusPill";
import InitialsAvatar from "@/components/shared/InitialsAvatar";
import Footer from "@/components/Footer";
import SamsungDockCredit from "@/components/shared/SamsungDockCredit";
import logoWhite from "@/assets/fieldlynk-logo-white.png";
import { toVisit, type ScheduleRep } from "@/lib/repSchedule";
import { buildJobCard } from "@/lib/jobCards";
import type { CommissionRollup } from "@/lib/repCommission";

const params = new URLSearchParams(location.search);
const surface = (params.get("surface") || "schedule") as "schedule" | "jobs" | "quotes" | "invoices";
const dark = params.get("theme") === "dark";
const phone = params.get("view") === "phone";

const root = document.documentElement;
root.classList.add("v7-shell");
root.classList.toggle("dark", dark);
root.classList.toggle("light", !dark);
root.style.colorScheme = dark ? "dark" : "light";

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, enabled: false } } });

const reps: ScheduleRep[] = [
  { id: "thabo", name: "Thabo Mokoena", lane: "sales", title: "Site Visit Rep · North" },
  { id: "pieter", name: "Pieter van der Merwe", lane: "sales", title: "Lead Installer · South" },
  { id: "kyle", name: "Kyle Naidoo", lane: "service", title: "Service Tech · East" },
];

const visits = [
  toVisit({ key: "v1", scheduleId: "s1", leadId: "l1", agentId: "thabo", date: "2026-12-21", start: "08:30", end: "09:30", status: "completed", customerName: "J. Pretorius", address: "1 Main, Centurion", serviceType: "Site visit" }),
  toVisit({ key: "v3", scheduleId: "s3", leadId: "l3", jobId: "j3", agentId: "pieter", date: "2026-12-22", start: "09:00", end: "11:30", status: "scheduled", customerName: "M. Dlamini", address: "4 Oak, Sandton", jobType: "installation" }),
  toVisit({ key: "v5", scheduleId: "s5", leadId: "l5", agentId: "thabo", date: "2026-12-24", start: "09:00", end: "11:00", status: "in_progress", customerName: "R. Botha (Sample)", address: "Sample address, Somerset West", notes: "Sample Home — 18 000 BTU Sizing", serviceType: "Site visit" }),
  toVisit({ key: "v6", scheduleId: "s6", leadId: "l6", agentId: "kyle", date: "2026-12-24", start: "12:00", end: "13:15", status: "accepted", customerName: "S. Mahlangu", address: "2 River, Bloemfontein", serviceType: "Service" }),
  toVisit({ key: "v7", scheduleId: "s7", leadId: "l7", agentId: "thabo", date: "2026-12-24", start: "08:00", end: "08:45", status: "completed", customerName: "J. Pretorius", address: "1 Main, Centurion", serviceType: "Site visit" }),
  toVisit({ key: "v9", scheduleId: "s9", leadId: "l9", agentId: "thabo", date: "2026-12-24", start: "11:30", end: "12:30", status: "accepted", customerName: "K. Pillay", address: "8 Beach, Umhlanga", serviceType: "Service" }),
  toVisit({ key: "v10", scheduleId: "s10", leadId: "l10", jobId: "j10", agentId: "thabo", date: "2026-12-24", start: "13:00", end: "14:30", status: "scheduled", customerName: "M. Dlamini", address: "4 Oak, Sandton", jobType: "installation" }),
  toVisit({ key: "v12", scheduleId: "s12", leadId: "l12", jobId: "j12", agentId: "pieter", date: "2026-12-27", start: "09:00", end: "17:00", status: "scheduled", customerName: "D. Fourie", address: "7 Bay, Gqeberha", jobType: "installation" }),
];

const commission: CommissionRollup = { payable: 12450, pending: 4800, accepted: 9, quoted: 14, acceptedLabel: "9 / 14" };
const fixture: ScheduleFixture = {
  today: "2026-12-24",
  role: phone ? "sales" : "admin",
  userId: phone ? "thabo" : "johan",
  userName: phone ? "Thabo M." : "Johan",
  reps,
  visits,
  commission,
  commissionByRep: { thabo: commission },
  forceDesktop: !phone,
  forceMobile: phone,
  selectedRepId: "thabo",
  openVisitKey: "",
};

const now = new Date("2026-12-24T10:30:00+02:00");
const jobCards = [
  buildJobCard({ id: "j-late", title: "Repair, no cooling", job_type: "repair", status: "scheduled", scheduled_for: "2026-12-23T08:00:00+02:00", clientName: "A. van Wyk", place: "Stellenbosch", assignees: ["Kyle Naidoo"], late: true }, now),
  buildJobCard({ id: "j-site", title: "Installation, 3 wall units", job_type: "installation", status: "in_progress", scheduled_for: "2026-12-24T08:00:00+02:00", started_at: "2026-12-24T08:10:00+02:00", clientName: "M. Dlamini", place: "Sandton", assignees: ["Pieter van der Merwe"] }, now),
  buildJobCard({ id: "j-booked", title: "Annual service", job_type: "service", status: "scheduled", scheduled_for: "2026-12-24T13:00:00+02:00", clientName: "K. Pillay", place: "Umhlanga", assignees: ["Kyle Naidoo"] }, now),
  buildJobCard({ id: "j-done", title: "Site survey", job_type: "survey", status: "completed", scheduled_for: "2026-12-24T09:00:00+02:00", clientName: "J. Pretorius", place: "Centurion", assignees: ["Thabo Mokoena"] }, now),
];

const quotes = [
  { id: "q1", client: "R. Botha (Sample)", status: "draft", amount: "R 6 100,00", ref: "Draft", date: "22 Dec" },
  { id: "q2", client: "M. Dlamini", status: "sent", amount: "R 12 400,00", ref: "Q-2026-9001", date: "20 Dec" },
  { id: "q3", client: "K. Pillay", status: "viewed", amount: "R 8 250,00", ref: "Q-2026-9002", date: "18 Dec" },
  { id: "q4", client: "A. van Wyk", status: "accepted", amount: "R 15 900,00", ref: "Q-2026-9003", date: "16 Dec" },
  { id: "q5", client: "S. Mahlangu", status: "accepted", amount: "R 9 750,00", ref: "Q-2026-9004", date: "12 Dec" },
];

const invoices = [
  { id: "i1", client: "M. Dlamini", status: "sent", amount: "R 12 400,00", ref: "INV-1041", date: "20 Dec", paid: 0, total: 12400 },
  { id: "i2", client: "K. Pillay", status: "partially_paid", amount: "R 2 475,00", ref: "INV-1048", date: "18 Dec", paid: 5775, total: 8250 },
  { id: "i3", client: "A. van Wyk", status: "paid", amount: "R 15 900,00", ref: "INV-1052", date: "16 Dec", paid: 15900, total: 15900 },
  { id: "i4", client: "S. Mahlangu", status: "overdue", amount: "R 9 750,00", ref: "INV-1060", date: "10 Dec", paid: 0, total: 9750 },
  { id: "i5", client: "J. Pretorius", status: "draft", amount: "R 0,00", ref: "INV-1066", date: "24 Dec", paid: 0, total: 0 },
];

function Dock() {
  if (!phone) return null;
  const tabs = ["Home", "Jobs", "Schedule", "Quotes", "More"];
  return (
    <nav className="v8-tabs" data-testid="harness-dock" aria-label="Phone tabs">
      <div className="fl-dock-tabs flex w-full">
        {tabs.map((label) => (
          <button key={label} type="button" className={`v8-tab flex-1 ${label.toLowerCase() === surface || (surface === "invoices" && label === "More") ? "is-active" : ""}`}>
            {label}
          </button>
        ))}
      </div>
      <SamsungDockCredit />
    </nav>
  );
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const nav = ["Home", "Clients", "Jobs", "Schedule", "Quotes", "Invoices"];
  return (
    <div className={`flex min-h-screen flex-col bg-[#D6DEE5] dark:bg-[#0B1626] ${phone ? "pb-[var(--fl-phone-clear)]" : ""}`} data-testid={`surface-${surface}`}>
      <div className="flex min-h-0 flex-1">
        {!phone && (
          <aside className="v8-richer-halo hidden w-[240px] shrink-0 flex-col lg:flex" data-testid="harness-sidebar">
            <div className="v8-side flex h-full flex-col">
              <div className="border-b border-white/10 px-4 py-3 text-center">
                <img src={logoWhite} alt="Field Lynk" className="mx-auto h-10 w-auto" />
                <div className="mt-1 text-[11px] text-white/70">Massair CT (Pty) Ltd</div>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
                {nav.map((label) => (
                  <div key={label} className={`rounded-xl px-3 py-2 text-sm ${label.toLowerCase() === surface ? "bg-white/15 font-semibold" : "text-white/90"}`}>{label}</div>
                ))}
              </nav>
              <div className="v8-foot px-3 pb-3">
                <div className="flex items-center gap-2">
                  <InitialsAvatar name="Johan Botha" size={44} status="online" />
                  <span className="text-xs text-white/80">Johan · Admin</span>
                </div>
              </div>
            </div>
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center gap-3 bg-[#136386] px-4 text-white dark:bg-[#2B3138]">
            <b className="truncate">{title}</b>
            <span className="ml-auto text-xs text-white/80">{dark ? "Dark" : "Light"} · {phone ? "390" : "1440"}</span>
          </header>
          <main className="min-h-0 flex-1 overflow-auto p-3 sm:p-5">{children}</main>
          {!phone && <Footer />}
        </div>
      </div>
      <Dock />
    </div>
  );
}

function QuotesSurface() {
  return (
    <Shell title="Quotes">
      <p className="mb-3 text-sm text-muted-foreground">Demo harness, sample quotes. No client data is used.</p>
      {phone ? (
      <div className="space-y-2" data-testid="quotes-list-cards">
        {quotes.map((row) => {
          const stage = quoteStageProgress({ status: row.status });
          const accent = cardAccent({});
          return (
          <ListCard
            key={row.id}
            onOpen={() => undefined}
            title={row.client}
            chip={<StatusPill status={row.status} />}
            amount={row.amount}
            date={`${row.ref} · ${row.date}`}
            stacked
            accent={accent}
            bar={<ProportionalDataBar percent={stage.percent} label={stage.label} ariaLabel={stage.ariaLabel} accent={accent} />}
          />
          );
        })}
      </div>
      ) : (
      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm dark:border-white/10" data-testid="quotes-list-table">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="p-3">Reference</th>
              <th className="p-3">Client</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((row) => {
              const stage = quoteStageProgress({ status: row.status });
              return (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="p-3 font-mono font-bold">{row.ref}</td>
                  <td className="p-3">{row.client}</td>
                  <td className="p-3">
                    <StatusPill status={row.status} />
                    <div className="mt-1.5 max-w-[180px]">
                      <ProportionalDataBar percent={stage.percent} label={stage.label} ariaLabel={stage.ariaLabel} ticks={false} />
                    </div>
                  </td>
                  <td className="p-3 text-right font-bold tabular-nums">{row.amount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </Shell>
  );
}

function InvoicesSurface() {
  return (
    <Shell title="Invoices">
      <p className="mb-3 text-sm text-muted-foreground">Demo harness, sample invoices. No client data is used.</p>
      <div className="space-y-2" data-testid="invoices-list-cards">
        {invoices.map((row) => {
          const pay = invoicePaymentProgress(row.paid, row.total);
          const accent = cardAccent({ urgent: row.status === "overdue", inProgress: row.status === "partially_paid" });
          return (
          <ListCard
            key={row.id}
            onOpen={() => undefined}
            stacked
            title={row.client}
            chip={<StatusPill status={row.status} />}
            amount={row.amount}
            date={`${row.ref} · ${row.date}`}
            accent={accent}
            bar={<ProportionalDataBar percent={pay.percent} label={pay.label} ariaLabel={pay.ariaLabel} accent={accent} />}
          />
          );
        })}
      </div>
    </Shell>
  );
}

function JobsSurface() {
  return (
    <Shell title="Jobs">
      <p className="mb-3 text-sm text-muted-foreground">Demo harness, sample jobs. No client data is used.</p>
      <JobCardsView cards={jobCards} onOpen={() => undefined} />
    </Shell>
  );
}

function ScheduleSurface() {
  const page = <AdminRepSchedulePage fixture={fixture} />;
  if (phone) {
    return (
      <div className="min-h-screen pb-[var(--fl-phone-clear)]" data-testid="surface-schedule">
        {page}
        <Dock />
      </div>
    );
  }
  return <Shell title="Schedule">{page}</Shell>;
}

function App() {
  if (surface === "jobs") return <JobsSurface />;
  if (surface === "quotes") return <QuotesSurface />;
  if (surface === "invoices") return <InvoicesSurface />;
  return <ScheduleSurface />;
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
