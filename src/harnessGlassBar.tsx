/**
 * Signed-out preview of the phone bottom bar and dark-glass surfaces.
 * Uses the live app CSS. Sample rows only — not Massair CT totals.
 */
import "./index.css";
import "@/components/v8/v8.css";
import "@/components/v8/glassDock.css";
import "@/components/dashboard/frosted/frosted.css";
import "@/components/dashboard/frosted/dixiDark.css";
import "@/components/schedule/repSchedule.css";
import { createRoot } from "react-dom/client";
import { Briefcase, Home, MoreHorizontal, Wallet } from "lucide-react";
import Footer from "@/components/Footer";
import SamsungDockCredit from "@/components/shared/SamsungDockCredit";
import logoWhite from "@/assets/fieldlynk-logo-white.png";

const params = new URLSearchParams(location.search);
const dark = params.get("theme") === "dark";
const page = params.get("page") === "schedule" ? "schedule" : "home";
const desktop = params.get("view") === "desktop";
const scrolled = params.get("scroll") === "bottom";

const root = document.documentElement;
root.classList.add("v7-shell");
root.classList.toggle("dark", dark);
root.classList.toggle("light", !dark);
root.style.colorScheme = dark ? "dark" : "light";

function Tabs() {
  const item = (label: string, Icon: typeof Home, active: boolean) => (
    <button key={label} type="button" className={active ? "v8-tab is-active" : "v8-tab"}>
      <Icon className="h-5 w-5" />
      <span>{label}</span>
    </button>
  );
  return (
    <nav
      className="v8-tabs lg:hidden fixed bottom-0 inset-x-0 z-40 border-t"
      data-testid="v8-bottom-nav"
    >
      <div className="fl-dock-tabs grid" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))" }}>
        {item("Home", Home, page === "home")}
        {item("Jobs", Briefcase, false)}
        {item("Invoices", Wallet, false)}
        <button type="button" className="v8-tab">
          <MoreHorizontal className="h-5 w-5" />
          <span>More</span>
        </button>
      </div>
      <SamsungDockCredit />
    </nav>
  );
}

function HomeBody() {
  return (
    <div className="fd-stage" data-testid="fd-stage">
      <div className="fd-canvas" data-testid="home-dashboard">
        <div className="fd-dash">
          <div className="fd-head">
            <div>
              <h1 className="fd-greet">Good evening, <span className="fd-greet-name">Johan</span></h1>
              <p className="fd-gsub">Thursday, 24 December · 2 items need your attention</p>
              <span className="fd-live"><i aria-hidden="true" /> Live · 3 active jobs</span>
            </div>
            <div className="fd-hbtns">
              <button type="button" className="fd-pill light">Customize</button>
              <button type="button" className="fd-pill dark">New Quote</button>
            </div>
          </div>
          <section className="fd-card fd-rc">
            <div className="fd-ct">
              <div>
                <h2>Revenue</h2>
                <p>R 186 400 in the last 6 months · December so far</p>
              </div>
            </div>
            <div className="fd-mini">
              <div className="fd-mt"><span>This month</span><b>R 42 180</b></div>
              <div className="fd-mt"><span>Outstanding</span><b>R 30 000</b></div>
            </div>
          </section>
          <div className="fd-row2">
            <section className="fd-card fd-kpi"><div className="fd-kpi-lab">Quotes sent</div><div className="fd-kpi-fig">14</div><div className="fd-kpi-sub">This month</div></section>
            <section className="fd-card fd-kpi"><div className="fd-kpi-lab">Accepted</div><div className="fd-kpi-fig">9</div><div className="fd-kpi-sub">This month</div></section>
          </div>
          <section className="fd-card fd-rc">
            <div className="fd-ct"><h2>Open leads</h2></div>
            <p className="fd-gsub">R. Botha · Sample Home · quoting</p>
            <p className="fd-gsub">M. Dlamini · Sandton · waiting on the customer</p>
            <p className="fd-gsub">K. Pillay · Umhlanga · accepted, no job yet</p>
          </section>
          <section className="fd-card fd-rc">
            <div className="fd-ct"><h2>Jobs being done</h2></div>
            <p className="fd-gsub">Installation · Fixture client · Claremont</p>
            <p className="fd-gsub">Service · K. Pillay · Umhlanga</p>
          </section>
          <section className="fd-card fd-rc">
            <div className="fd-ct"><h2>Work in motion</h2></div>
            <p className="fd-gsub">First fix · House 12 · Durbanville</p>
            <p className="fd-gsub">Commission · House 4 · Stellenbosch</p>
          </section>
          <section className="fd-card fd-rc" data-testid="home-last-card">
            <div className="fd-ct"><h2>Expected deposits</h2></div>
            <p className="fd-gsub">Client 7 · deposit due 12 Nov · R 28 000</p>
            <p className="fd-gsub">Client 4 · final due 28 Nov · R 96 000</p>
          </section>
        </div>
        {!desktop && (
          <div className="fl-scroll-footer lg:hidden">
            <Footer />
          </div>
        )}
      </div>
    </div>
  );
}

function ScheduleBody() {
  return (
    <div className="frs v8-scope space-y-4 p-3 md:p-6" data-testid="schedule-page" style={{ paddingBottom: 120 }}>
      <h1 className="text-2xl font-extrabold">Schedule</h1>
      <p className="text-sm text-muted-foreground">Sample week · not live Massair CT visits</p>
      <div className="frs-card p-4">
        <b>Thursday 24 Dec</b>
        <p className="mt-2 text-sm">08:00 · Site visit · R. Botha · Somerset West</p>
        <p className="text-sm">11:30 · Service · K. Pillay · Umhlanga</p>
        <p className="text-sm">13:00 · Installation · M. Dlamini · Sandton</p>
      </div>
      <div className="frs-card p-4">
        <b>Friday 25 Dec</b>
        <p className="mt-2 text-sm">No visits booked</p>
      </div>
      <div className="rounded-lg border bg-card p-4 shadow-sm" data-testid="schedule-table-card">
        <b>Week list</b>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="border-b text-left"><th className="py-2">When</th><th>Client</th><th>Work</th></tr></thead>
          <tbody>
            <tr className="border-b"><td className="py-2">Thu 08:00</td><td>R. Botha</td><td>Site visit</td></tr>
            <tr className="border-b"><td className="py-2">Thu 11:30</td><td>K. Pillay</td><td>Service</td></tr>
            <tr><td className="py-2">Thu 13:00</td><td>M. Dlamini</td><td>Installation</td></tr>
          </tbody>
        </table>
      </div>
      <div className="frs-card p-4">
        <b>Coming up</b>
        <p className="mt-2 text-sm">Sat 26 Dec · Service · P. Govender · Ballito</p>
      </div>
      <div className="frs-card p-4">
        <b>Sunday 27 Dec</b>
        <p className="mt-2 text-sm">09:00 · Installation · D. Fourie · Gqeberha</p>
        <p className="text-sm">12:15 · Site visit · T. Nkosi · Centurion</p>
      </div>
      <div className="rounded-lg border bg-card p-4 shadow-sm" data-testid="schedule-last-card">
        <b>Notes</b>
        <p className="mt-2 text-sm">Last card on this sample Schedule page.</p>
      </div>
      {!desktop && (
        <div className="fl-scroll-footer lg:hidden">
          <Footer />
        </div>
      )}
    </div>
  );
}

function Sidebar() {
  const nav = ["Home", "Clients", "Jobs", "Schedule", "Quotes", "Invoices", "Commissions"];
  return (
    <aside className="v8-richer-halo hidden lg:flex h-full w-[240px] shrink-0 flex-col" data-testid="harness-sidebar">
      <div className="v8-band">
        <img src={logoWhite} alt="Field Lynk" className="v8-band-logo" />
      </div>
      <nav className="v8-navlist flex-1 overflow-auto px-2 py-3">
        {nav.map((label) => (
          <div key={label} className={`v8-nav${(page === "home" && label === "Home") || (page === "schedule" && label === "Schedule") ? " is-active" : ""}`}>
            {label}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function App() {
  const body = page === "schedule" ? <ScheduleBody /> : <HomeBody />;
  return (
    <div className="app-surface flex h-screen h-[100dvh] flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {desktop && <Sidebar />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="v8-bar-hdr shrink-0 border-b px-4 py-3 text-white" data-testid="v7-header">
            <div className="flex items-center gap-3">
              <img src={logoWhite} alt="" className="h-8 w-auto lg:hidden" />
              <b>{page === "schedule" ? "Schedule" : "Home"}</b>
            </div>
          </header>
          <main
            data-scroll-root
            className={`app-surface flex-1 min-h-0 ${page === "home" ? "flex flex-col overflow-hidden" : "overflow-auto scroll-bounce scroll-room"}`}
          >
            {body}
          </main>
          {desktop && (
            <div>
              <Footer />
            </div>
          )}
          {!desktop && <Tabs />}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);

if (scrolled) {
  const go = () => {
    const nodes = [
      document.querySelector<HTMLElement>(".fd-canvas"),
      document.querySelector<HTMLElement>("[data-scroll-root]"),
    ];
    for (const canvas of nodes) {
      if (canvas) canvas.scrollTop = canvas.scrollHeight;
    }
  };
  window.setTimeout(go, 250);
  window.setTimeout(go, 800);
  window.setTimeout(go, 1400);
}
