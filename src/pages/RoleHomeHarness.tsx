/** Dev-only shots of the approved role homes. Numbers here are harness rows, not Massair CT. */
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { countAdminHome, type HomeInvoice, type HomePayment } from "@/lib/adminHomeCount";
import { ADMIN_HOME_ROUTES, cashProjectionSlices } from "@/lib/roleHome";
import { buildMaterialCheck, type SourceLine, type StockHand } from "@/lib/materialCheck";
import { buildHomeRowDetail, homeRowSubtitle, type HomeRowSource } from "@/lib/homeRowPlace";
import { buildYardHome, type YardJob } from "@/lib/yardView";
import RoleMapFrame from "@/components/v8/roleHome/RoleMapFrame";
import { OpenLeadsCard } from "@/components/v8/roleHome/OpenLeadsCard";
import { OpenLeadFollowUpTodo } from "@/components/v8/roleHome/OpenLeadFollowUpTodo";
import { renderPreviewSignatureHtml } from "@/lib/previewEmailSignature";
import { AdminHomeScreen, SalesHomeScreen, SalesJobScreen, TechHomeScreen, TechJobScreen, YardViewScreen } from "@/components/v8/roleHome/screens";
import { deriveHomeKpis, jobsTodayFromStages } from "@/lib/homeKpis";
import FrostedDashboard from "@/components/dashboard/frosted/FrostedDashboard";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import { ExpectedFinalPaymentField } from "@/components/invoicing/ExpectedFinalPaymentField";
import { MaterialsDesk } from "@/components/stock/MaterialsDesk";
import NewAdminHeader from "@/components/admin/NewAdminHeader";
import { Map as MapIcon } from "lucide-react";
import CompanyLogo from "@/components/shared/CompanyLogo";
import { HomeLogoLink } from "@/components/shared/HomeLogoLink";
import { V8_HEADER_LOGO_CLASS, V8_HEADER_ROW_CLASS } from "@/components/shared/v8HeaderLogo";

const DEMO = "00000000-0000-4000-8000-0000000000aa";
const hand = (id: string, label: string, qty: number, productId: string): StockHand => ({ id, label, qty, productId });
const line = (over: Partial<SourceLine> & { id: string }): SourceLine => ({ source: "quote", quantity: 1, ...over });

const install = buildMaterialCheck({
  kind: "installation",
  stockKnown: true,
  lines: [
    line({ id: "cu", name: "Copper pipe", lengthM: 6, productId: "p-cu" }),
    line({ id: "br", name: "Wall brackets", quantity: 1, productId: "p-br" }),
    line({ id: "in", name: "Indoor cassette", productType: "ac_unit", quantity: 1, productId: "p-in" }),
    line({ id: "out", name: "Outdoor unit", code: "RXM35", productType: "ac_unit", quantity: 1, productId: "p-out" }),
  ],
  stock: [
    hand("s-cu", "Copper pipe", 12, "p-cu"),
    hand("s-br", "Wall brackets", 4, "p-br"),
    hand("s-in", "Indoor cassette", 0, "p-in"),
    hand("s-out", "Outdoor unit", 0, "p-out"),
  ],
});

const service = buildMaterialCheck({
  kind: "service",
  stockKnown: true,
  lines: [
    line({ id: "unit", name: "Indoor cassette", productType: "ac_unit", quantity: 1, productId: "p-in" }),
    line({ id: "cu", name: "Copper pipe", lengthM: 18, productId: "p-cu" }),
    line({ id: "br", name: "Wall brackets", quantity: 1, productId: "p-br" }),
  ],
  stock: [hand("s-in", "Indoor cassette", 3, "p-in")],
});

const HARNESS_NOW = new Date("2026-11-07T08:00:00+02:00");
const harnessInvoices = [
  { id: "w", company_id: DEMO, status: "draft", grand_total: 1500, invoice_number: "DEMO-1", customer_name: "Harness client" },
  { id: "d1", company_id: DEMO, status: "sent", sent_at: "2026-11-01", grand_total: 8000, notes: "DEPOSIT", invoice_number: "DEMO-D1", customer_name: "Demo client A", expected_deposit_date: "2026-11-12" },
  { id: "d2", company_id: DEMO, status: "sent", sent_at: "2026-11-01", grand_total: 4500, notes: "DEPOSIT", invoice_number: "DEMO-D2", customer_name: "Demo client B", expected_deposit_date: "2026-11-19" },
  { id: "f", company_id: DEMO, status: "sent", sent_at: "2026-11-01", grand_total: 22000, notes: "Final", invoice_number: "DEMO-F", customer_name: "Demo client C", expected_final_date: "2026-11-28" },
];
const harnessCounts = countAdminHome({ companyId: DEMO, now: HARNESS_NOW, invoices: harnessInvoices });

/** INV-045 shape: 70% deposit on a full invoice, note does not start with DEPOSIT. */
const INV045_TOTAL = 61461.99;
const INV045_DEPOSIT = 43023.39;
const CASE_NOW = new Date("2026-11-18T10:00:00+02:00");
function inv045Case(which: "deposit" | "final") {
  const invoice: HomeInvoice = {
    id: "inv-045",
    company_id: DEMO,
    status: "sent",
    sent_at: "2026-11-16T08:00:00+02:00",
    issue_date: "2026-11-16",
    grand_total: INV045_TOTAL,
    deposit_amount: INV045_DEPOSIT,
    deposit_type: "percent",
    notes: "70% deposit due now. Balance on completion.",
    invoice_number: "INV-045",
    customer_name: "Mark Le Grange",
  };
  const payments: HomePayment[] = which === "final"
    ? [{ id: "p045", invoice_id: "inv-045", company_id: DEMO, amount: INV045_DEPOSIT, status: "paid", payment_date: "2026-11-17" }]
    : [];
  const bank = {
    accounts: [{ id: "a", label: "Demo current", account_ref: null, include: true, sort: 1 }],
    balances: [{ id: "b", account_id: "a", balance: 12500, as_of: "2026-11-16", created_at: "2026-11-16T08:00:00Z" }],
  };
  return {
    counts: countAdminHome({ companyId: DEMO, now: CASE_NOW, invoices: [invoice], payments }),
    model: buildYardHome({
      companyId: DEMO,
      now: CASE_NOW,
      invoices: [invoice],
      payments,
      bankState: "ready",
      bank,
      booksState: "ready",
      books: { receipts: [], commitments: [], allocations: [] },
    }),
  };
}
const harnessJob = (over: Partial<YardJob> & { id: string }): YardJob => ({
  company_id: DEMO, status: "scheduled", title: "Install", job_type: "installation", customer_name: "Demo client", ...over,
});
function crewCard(id: string, who: string, type: string, where: string, client: string, projectName: string, houseNo: string, siteAddress: string) {
  const source: HomeRowSource = { client, projectName, houseNo, siteAddress, status: "scheduled" };
  return {
    id, href: `/admin/jobs/demo-${id}`, who, type, where, client,
    place: homeRowSubtitle(source),
    detail: buildHomeRowDetail(source),
  };
}
const yard = buildYardHome({
  companyId: DEMO,
  now: HARNESS_NOW,
  invoices: harnessInvoices,
  jobs: [
    harnessJob({ id: "leave-1", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", scheduled_for: "2026-11-07T06:30:00+02:00", assignee_name: "Tech A", address: "18 Estate Road, Paarl", quote_id: "h18", title: "Install" }),
    harnessJob({ id: "leave-2", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", scheduled_for: "2026-11-07T08:00:00+02:00", assignee_name: "Tech B", job_type: "service", title: "Service", address: "32 Estate Road, Paarl", quote_id: "h32" }),
    harnessJob({ id: "road-1", customer_name: "Demo client C", status: "dispatched", en_route_at: "2026-11-07T07:10:00+02:00", scheduled_for: "2026-11-07T07:00:00+02:00", assignee_name: "Tech A", address: "8 Demo Street, Sea Point" }),
    harnessJob({ id: "done-1", customer_name: "Demo client D", status: "completed", completed_at: "2026-11-07T09:00:00+02:00", scheduled_for: "2026-11-07T05:00:00+02:00", assignee_name: "Tech B", address: "3 Demo Avenue, Wynberg" }),
  ],
  leads: [
    { id: "n1", company_id: DEMO, status: "pending", customer_name: "Demo Client 1", primary_intent: "sales", service_type: "installation" },
    { id: "n2", company_id: DEMO, status: "pending", customer_name: "Demo Client 2", primary_intent: "sales", service_type: "service" },
  ],
  quotes: [
    { id: "qd", company_id: DEMO, status: "draft", total: 1000, created_at: "2026-11-01", customer_name: "Demo Client 3", quote_number: "D-1", lead_id: "lead-3", client_summary: "Office split" },
    { id: "qs", company_id: DEMO, status: "sent", total: 2000, created_at: "2026-11-01", sent_at: "2026-11-02", customer_name: "Demo Client 4", quote_number: "S-1", lead_id: "lead-4", site_address: "4 Harbour Road, Observatory" },
    { id: "h18", company_id: DEMO, status: "draft", total: 76427, created_at: "2026-11-01", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", quote_number: "0000086", project_name: "Paarl Estate", house_no: "18", site_address: "18 Estate Road, Paarl", client_summary: "Lounge and bedrooms", line_names: ["12 000 BTU midwall", "18 000 BTU cassette"] },
    { id: "h32", company_id: DEMO, status: "sent", total: 81200, created_at: "2026-11-01", sent_at: "2026-11-02", viewed_at: "2026-11-03", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", quote_number: "0000091", project_name: "Paarl Estate", house_no: "32", site_address: "32 Estate Road, Paarl", line_names: ["24 000 BTU cassette"] },
  ],
  leadService: { "lead-3": "installation", "lead-4": "repair" },
  bankState: "ready",
  bank: {
    accounts: [{ id: "a", label: "Demo current", account_ref: null, include: true, sort: 1 }],
    balances: [{ id: "b", account_id: "a", balance: 12500, as_of: "2026-11-03", created_at: "2026-11-03T08:00:00Z" }],
  },
  booksState: "ready",
  books: {
    receipts: [
      { id: "hand-open", source: "manual", invoice_id: null, quote_id: null, ref: "HAND-1", client: "Harbour cash", part: "other", amount_incl: 2500, vat_incl: 0, expected_date: "2026-11-10", leeway_days: 0, confidence: 60, status: "expected", received_date: null, note: null },
      { id: "hand-nodate", source: "manual", invoice_id: null, quote_id: null, ref: "HAND-2", client: "No date yet", part: "other", amount_incl: 800, vat_incl: 0, expected_date: null, leeway_days: 0, confidence: 60, status: "expected", received_date: null, note: null },
    ],
    commitments: [],
    allocations: [],
  },
});

/** Johan's 17 Nov phone: overdue finals were hidden inside Next 7 days and Next 30 days. */
const SHOT_NOW = new Date("2026-11-17T08:04:00+02:00");
const shotFinals = [
  { id: "f1", total: 200000, date: "2026-11-09", name: "Raymond Kark", number: "FIN-9" },
  { id: "f2", total: 150000, date: "2026-11-10", name: "Harbour House", number: "FIN-10" },
  { id: "f3", total: 100000, date: "2026-11-16", name: "Sea Point", number: "FIN-16" },
  { id: "f4", total: 63036, date: "2026-11-01", name: "Claremont", number: "FIN-1" },
];
const shotYard = buildYardHome({
  companyId: DEMO,
  now: SHOT_NOW,
  invoices: [
    { id: "draft-shot", company_id: DEMO, status: "draft", grand_total: 400, invoice_number: "INV-400", customer_name: "Raymond Kark" },
    ...shotFinals.map((row) => ({
      id: row.id, company_id: DEMO, status: "sent", sent_at: "2026-11-01", grand_total: row.total, notes: "Final",
      invoice_number: row.number, customer_name: row.name, expected_final_date: row.date,
    })),
  ],
  jobs: [3, 4, 5, 10].map((day) => harnessJob({
    id: `shot-${day}`, customer_name: "Demo client", scheduled_for: `2026-11-${String(day).padStart(2, "0")}T08:00:00+02:00`, job_type: "installation",
  })),
  leads: Array.from({ length: 17 }, (_, i) => ({
    id: `shot-lead-${i + 1}`, company_id: DEMO, status: "pending", customer_name: `Open lead ${i + 1}`, primary_intent: "sales", service_type: "installation",
  })),
  bankState: "ready" as const,
  bank: {
    accounts: [{ id: "fnb", label: "FNB Business", account_ref: "…563591", include: true, sort: 1 }],
    balances: [{ id: "bal", account_id: "fnb", balance: 38, as_of: "2026-11-16", created_at: "2026-11-16T08:00:00Z", source: "walda" as const }],
  },
  booksState: "ready" as const,
  books: {
    receipts: [{
      id: "dep-in", source: "field_lynk" as const, invoice_id: "dep-in", quote_id: null, ref: "DEP", client: "Raymond Kark",
      part: "deposit" as const, amount_incl: 1000, vat_incl: 0, expected_date: null, leeway_days: 0, confidence: 100,
      status: "received" as const, received_date: "2026-11-01", note: null,
    }],
    commitments: [
      { id: "c1", source_key: null, invoice_id: "dep-in", quote_id: null, job_id: "job-1", project: "JOB Raymond", item: "Outdoor unit", kind: "unit" as const, qty: 1, supplier: "Samsung", unit_cost_excl: 400000, vat_rate: 0, status: "needed" as const, pay_date: "2026-11-09", note: null },
      { id: "c2", source_key: null, invoice_id: "dep-in", quote_id: null, job_id: "job-1", project: "JOB Raymond", item: "Copper", kind: "material" as const, qty: 1, supplier: "One Stop", unit_cost_excl: 165711, vat_rate: 0, status: "needed" as const, pay_date: "2026-11-16", note: null },
    ],
    allocations: [],
  },
});

const leadsYard = buildYardHome({
  companyId: DEMO,
  now: HARNESS_NOW,
  invoices: harnessInvoices,
  quotes: [
    { id: "old", company_id: DEMO, status: "draft", total: 76427, created_at: "2026-08-01T08:00:00+02:00", updated_at: "2026-08-20T08:00:00+02:00", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", quote_number: "0000086", project_name: "Paarl Estate", house_no: "18", site_address: "18 Estate Road, Paarl", client_summary: "Lounge and bedrooms", line_names: ["12 000 BTU midwall", "18 000 BTU cassette", "Piping kit"] },
    { id: "old32", company_id: DEMO, status: "sent", total: 81200, created_at: "2026-10-20T08:00:00+02:00", updated_at: "2026-11-02T08:00:00+02:00", sent_at: "2026-11-02T08:00:00+02:00", viewed_at: "2026-11-03T08:00:00+02:00", sent_channel: "email", sent_method: "email", open_lead_followup_at: "2026-11-06T08:00:00+02:00", customer_name: "CAPE ESTATES PAARL (Pty) Ltd", quote_number: "0000091", project_name: "Paarl Estate", house_no: "32", site_address: "32 Estate Road, Paarl", line_names: ["24 000 BTU cassette"] },
    { id: "wa", company_id: DEMO, status: "sent", total: 42800, created_at: "2026-11-04T08:00:00+02:00", updated_at: "2026-11-04T08:00:00+02:00", sent_at: "2026-11-04T08:00:00+02:00", sent_channel: "whatsapp", sent_method: "manual", open_lead_archive_at: "2027-01-25T08:00:00+02:00", customer_name: "Malona", quote_number: "Q-2026-0048", site_address: "8 Beach Road, Strand" },
    { id: "newq", company_id: DEMO, status: "draft", total: 991005, created_at: "2026-11-01T08:00:00+02:00", updated_at: "2026-11-02T08:00:00+02:00", customer_name: "Built Construction Solutions (Pty) Ltd", quote_number: "Q-2026-0043", client_summary: "New office split for the first-floor boardroom and the server room", site_address: "14 Main Road, Stellenbosch" },
  ],
  leads: [
    { id: "n1", company_id: DEMO, status: "pending", customer_name: "New enquiry", primary_intent: "sales", service_type: "installation", created_at: "2026-11-06T08:00:00+02:00", customer_address: "9 Long Street, Cape Town" },
  ],
  bankState: "ready",
  bank: { accounts: [], balances: [] },
  booksState: "ready",
  books: { receipts: [], commitments: [], allocations: [] },
});

const SALES_NAV = ["Home", "Pipeline", "Quotes", "Schedule", "Clients"];
const ADMIN_NAV = ["Home", "Jobs", "Invoices", "Stock", "Schedule", "Live map"];

function Bar({ title, tech, dark }: { title: string; tech: boolean; dark: boolean }) {
  const note = <p style={{ margin: 0, padding: "4px 12px", background: "#0F1B2A", color: "#fff", fontSize: 11, fontWeight: 600 }}>Demo - harness, not live Massair CT totals</p>;
  if (tech) {
    return (
      <div>
        <header data-testid="v8-field-top-bar" className="v8-bar-hdr v8-bar-over-halo shrink-0 border-b" style={{ background: "#136386", color: "#fff" }}>
          <div className={V8_HEADER_ROW_CLASS}>
            <HomeLogoLink data-testid="header-logo">
              <CompanyLogo className={V8_HEADER_LOGO_CLASS} />
            </HomeLogoLink>
          </div>
        </header>
        {note}
      </div>
    );
  }
  return (
    <div>
      <NewAdminHeader pageTitle={title} onSearch={() => undefined} onCreateLead={() => undefined} resolvedTheme={dark ? "dark" : "light"} toggleTheme={() => undefined} />
      {note}
    </div>
  );
}

function Side({ items }: { items: string[] }) {
  return (
    <aside className="v8-richer-halo v8-role-side" data-testid="role-side" aria-label="Side menu" style={{ position: "sticky", top: 0, alignSelf: "stretch" }}>
      <div className="v8-mark">Field Lynk</div>
      <div className="v8-mark-sync">SYNC</div>
      <nav aria-label="Main">
        {items.map((label, i) => (
          <div key={label} className={i === 0 ? "v8-side-item is-active" : "v8-side-item"} aria-current={i === 0 ? "page" : undefined} data-testid={label === "Live map" ? "v8-live-map" : undefined}>
            {label === "Live map" ? <MapIcon className="h-4 w-4" aria-hidden="true" /> : null}{label}
          </div>
        ))}
      </nav>
    </aside>
  );
}

export default function RoleHomeHarness() {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const dark = sp.get("theme") === "dark";
  const frostedHome = sp.get("frosted") === "1";
  const [menuOpen, setMenuOpen] = useState(sp.get("menu") === "1");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("v7-shell", frostedHome);
    return () => {
      document.documentElement.classList.remove("dark");
      document.documentElement.classList.remove("v7-shell");
    };
  }, [dark, frostedHome]);
  const view = sp.get("view") || "tech-home";
  const tablet = view.endsWith("tablet");
  const phone = !tablet;
  let body = null;
  let title = "Home";
  if (view === "tech-home" || view === "tech-home-tablet") {
    body = (
      <TechHomeScreen eyebrow="SATURDAY, 07 NOV" title="Good morning, Tech A" jobs={[
        { id: "a", href: "/dev/role-homes?view=tech-service", time: "08:30", type: "Service", area: "Observatory", client: "Demo Client 4", check: service },
        { id: "b", href: "/dev/role-homes?view=tech-job", time: "12:00", type: "Installation", area: "Claremont", client: "Demo Client 7", check: install },
        { id: "c", href: "/dev/role-homes?view=tech-service", time: "15:00", type: "Service", area: "Wynberg", client: "Demo Client 3", check: service },
      ]} />
    );
  } else if (view === "tech-job") {
    title = "Job";
    body = (
      <TechJobScreen type="Installation" client="Demo Client 7" area="Claremont" when="12:00" duration="About 3 hours" phone="021 000 0000 · demo number" address="24 Demo Lane, Claremont" navHref="#navigate" check={install} description="Install the indoor cassette and outdoor unit. Run copper pipe along the agreed route and test cooling." onLogParts={() => undefined} onComplete={() => undefined} />
    );
  } else if (view === "tech-service") {
    title = "Job";
    body = (
      <TechJobScreen type="Service" client="Demo Client 4" area="Observatory" when="08:30" duration="About 1 hour" phone="021 000 0001 · demo number" address="1 Demo Road, Observatory" navHref="#navigate" check={service} description="Repair visit. Consumables such as refrigerant. No new-unit pack." onLogParts={() => undefined} onComplete={() => undefined} />
    );
  } else if (view === "sales-home" || view === "sales-tablet") {
    body = (
      <SalesHomeScreen eyebrow="SATURDAY, 07 NOV" title="Good morning" appointments={[
        { id: "1", href: "/dev/role-homes?view=sales-home", time: "09:00", type: "Quote visit", place: "Newlands · Demo Client 4", chip: { label: "No technician yet", tone: "neutral" } },
        { id: "2", href: "/dev/role-homes?view=sales-home", time: "14:00", type: "Follow-up", place: "Rondebosch · Demo Client 3", chip: null },
      ]} booked={[
        { id: "j1", href: "/dev/role-homes?view=sales-job", when: "Tue", type: "Installation", client: "Demo Client 7", area: "Claremont", tech: "Tech A" },
        { id: "j2", href: "/dev/role-homes?view=sales-job", when: "Wed", type: "Service", client: "Demo Client 4", area: "Observatory", tech: "Tech B" },
        { id: "j3", href: "/dev/role-homes?view=sales-job", when: "Thu", type: "Installation", client: "Demo Client 3", area: "Wynberg", tech: "Tech A" },
        { id: "j4", href: "/dev/role-homes?view=sales-job", when: "Fri", type: "Service", client: "Demo Client 7", area: "Rondebosch", tech: "Tech B" },
      ]} />
    );
  } else if (view === "sales-job") {
    title = "Job";
    body = (
      <SalesJobScreen type="Installation" client="Demo Client 7" area="Claremont" when="Tue, 10 Nov · 12:00" duration="About 3 hours" tech="Tech A" phone="021 000 0000 · demo number" address="24 Demo Lane, Claremont, Cape Town · example address" navHref="#navigate" check={install} quoteHref="/dev/role-homes?view=sales-job" description="Install the indoor cassette and outdoor unit. Run copper pipe along the agreed route and test cooling." />
    );
  } else if (view === "admin-yard" || view === "admin-yard-tablet") {
    title = "Yard";
    body = (
      <YardViewScreen
        eyebrow="SATURDAY, 07 NOV"
        title="Good morning"
        companyName="Demo company (Pty) Ltd"
        invoice={yard.invoice.count > 0 ? yard.invoice : null}
        model={yard}
        onReview={() => navigate(ADMIN_HOME_ROUTES.reviewSend)}
        onInvoice={() => navigate(ADMIN_HOME_ROUTES.reviewSend)}
      />
    );
  } else if (view === "admin-leads" || view === "admin-leads-tablet") {
    title = "Open leads";
    body = (
      <div style={{ padding: 16 }}>
        <OpenLeadFollowUpTodo
          rows={leadsYard.openLeadRows}
          preview={sp.get("followup") === "1"}
          previewSignatureHtml={renderPreviewSignatureHtml({ name: "Johan Botha", email: "johan@0800becool.co.za" })}
          onLoadEmail={async () => "client@example.com"}
        />
        <OpenLeadsCard
          rows={leadsYard.openLeadRows}
          warnDays={30}
          actions={{
            forceMenuId: sp.get("menu") === "1" ? "quote:old" : null,
            forcePeekId: sp.get("peek") === "1" ? "quote:old" : null,
            canArchive: () => true,
            initialSelected: sp.get("select") === "1" || sp.get("review") === "1" || sp.get("mark") === "1" || sp.get("sent") === "1" ? (sp.get("sent") === "1" ? ["quote:old32", "quote:wa"] : ["quote:old", "quote:newq", ...(sp.get("mark") === "1" ? ["quote:old32"] : [])]) : undefined,
            previewMark: sp.get("mark") === "1" || sp.get("sent") === "1",
            previewNext: sp.get("next") === "1",
            previewReview: sp.get("review") === "1" ? [
              { id: "quote:old", customer: "CAPE ESTATES PAARL (Pty) Ltd", quoteRef: "0000086", amountLabel: "R76 427", email: null, phone: "021 000 0000", quoteId: "old", customerId: "c1", block: "No email — sending uses email" },
              { id: "quote:newq", customer: "Built Construction Solutions (Pty) Ltd", quoteRef: "Q-2026-0043", amountLabel: "R991 005", email: "built@example.com", phone: "082 000 0000", quoteId: "newq", customerId: "c2", block: null },
            ] : undefined,
          }}
        />
      </div>
    );
  } else if (view === "admin-stock" || view === "admin-stock-tablet") {
    title = "Stock";
    body = (
      <div style={{ padding: 12 }}>
        <MaterialsDesk
          totalLabel="R71 000"
          lines={[
            { label: "Cabling", detail: "120 m on hand", valueLabel: "R26 000" },
            { label: "Copper pipe", detail: "80 m on hand", valueLabel: "R25 000" },
            { label: "Aluminium pipe and lagging", detail: "40 m on hand", valueLabel: "R20 000" },
          ]}
          intakes={[
            { id: "cu", kind: "material_purchase", title: "One Stop · CU-19", meta: "3 Nov · unpaid", amountLabel: "R25 600" },
            { id: "cn", kind: "return", title: "One Stop · CN-1", meta: "Credit · copper pipe", amountLabel: "R2 560" },
            { id: "dd", kind: "direct_delivery", title: "RKP · 21217", meta: "Client paid the supplier · not stock", amountLabel: "—" },
          ]}
          averages={[{ id: "cu", label: "Copper pipe", per: "install", qty: "12", unit: "m" }]}
          onBuy={async () => undefined}
          onUsed={async () => undefined}
          onSaveAverage={async () => undefined}
          onDeleteAverage={async () => undefined}
        />
      </div>
    );
  } else if (view === "invoice-final" || view === "invoice-final-tablet") {
    title = "Invoice";
    body = (
      <div className="p-3" data-testid="invoice-final-harness">
        <h1 className="mb-2 text-lg font-extrabold text-[#0F1B2A] dark:text-[#EAF2FA]">INV-045 · Mark Le Grange</h1>
        <ExpectedFinalPaymentField
          preview
          invoice={{
            id: "inv-045",
            status: "sent",
            issue_date: "2026-11-16",
            expected_final_payment_date: sp.get("set") === "1" ? "2026-12-20" : null,
          }}
        />
      </div>
    );
  } else if (view === "admin-archived" || view === "admin-archived-tablet") {
    title = "Quotes";
    body = (
      <div style={{ padding: 16 }} data-testid="archived-quotes-harness">
        <div className="rh-card" style={{ background: "rgba(255,255,255,.86)", padding: 16, borderRadius: 19 }}>
          <div className="rh-head">
            <h2>Quotes</h2>
            <span className="rh-count">1</span>
          </div>
          <div style={{ display: "flex", gap: 6, margin: "8px 0 4px", flexWrap: "wrap" }}>
            {["All", "Draft", "Sent", "Archived"].map((label) => (
              <span key={label} data-testid={label === "Archived" ? "quotes-status-archived" : undefined} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d6e4ef", fontSize: 12, fontWeight: 700, background: label === "Archived" ? "#14324d" : "#fff", color: label === "Archived" ? "#fff" : "#1d3a54" }}>{label}</span>
            ))}
          </div>
          <p className="rh-muted">Same Archived filter as Quotes. Unarchive puts the quote back on Open leads.</p>
          <div className="rh-row" data-testid="archived-quote-row">
            <div>
              <b>CAPE ESTATES PAARL (Pty) Ltd</b>
              <div className="rh-muted">0000086 · R76 427</div>
              <div className="rh-muted">Archived · No activity for 30 days</div>
            </div>
            <button type="button" className="open-lead-quick" style={{ display: "inline-flex" }} data-testid="archived-unarchive">Unarchive</button>
          </div>
        </div>
      </div>
    );
  } else {
    const shot = sp.get("money") === "shot";
    const moneyCase = sp.get("case") === "final" ? "final" : sp.get("case") === "deposit" ? "deposit" : null;
    const cased = moneyCase ? inv045Case(moneyCase) : null;
    const home = cased ? cased.model : shot ? shotYard : yard;
    const panel = sp.get("panel");
    const frosted = sp.get("frosted") === "1";
    const emptyJobs = sp.get("empty") === "1";
    const jobsToday = jobsTodayFromStages(home.stages, home.jobs.today);
    const dash = frosted ? (
      <FrostedDashboard showMapLink preview={{
        payments: [{ amount: 12500, payment_date: todayInJohannesburg(), status: "paid" }],
        quotes: [
          { id: "qs", status: "sent", total: 2000, sent_at: `${todayInJohannesburg()}T08:00:00+02:00` },
          { id: "qa", status: "accepted", total: 9350, sent_at: `${todayInJohannesburg()}T08:00:00+02:00`, accepted_at: `${todayInJohannesburg()}T10:00:00+02:00` },
        ],
        activeJobs: 2,
        goal: 450000,
        owedTotal: 30000,
        owedLines: [
          { id: "d1", label: "DEMO-D1 · Demo client A", amountLabel: "R 8 000", href: "/admin/invoices?state=unpaid" },
          { id: "f", label: "DEMO-F · Demo client C", amountLabel: "R 22 000", href: "/admin/invoices?state=unpaid" },
        ],
        attention: sp.get("attention") === "1" ? { waitingCount: 1, waitingHref: "/admin/invoices?state=draft", overdueCount: 1, overdueInvoiceId: "inv-late" } : undefined,
      }} />
    ) : null;
    const ops = (
      <AdminHomeScreen
        hideGreeting={frosted}
        hideJobsBeingDone={frosted}
        kpis={frosted ? deriveHomeKpis({
          jobsToday: emptyJobs ? { total: 0, onSite: 0, booked: 0, done: 0 } : (jobsToday ? { ...jobsToday, href: home.jobs.todayHref } : null),
          newLeads: { count: 0, oldestMs: null },
          openQuotes: { count: 4, total: 219413 },
          readyToInvoice: { count: 1, total: 18400 },
        }) : undefined}
        eyebrow={moneyCase ? "WEDNESDAY, 18 NOV" : shot ? "TUESDAY, 17 NOV" : "SATURDAY, 07 NOV"}
        title="Good afternoon, Johan"
        companyName="Demo company (Pty) Ltd"
        invoice={home.invoice.count > 0 ? home.invoice : null}
        model={home}
        startPanel={panel === "deposits" || panel === "finals" || panel === "cash" || panel === "liabilities" ? panel : undefined}
        crew={emptyJobs ? [] : [
          crewCard("1", "Tech A", "Installation", "Paarl", "CAPE ESTATES PAARL (Pty) Ltd", "Paarl Estate", "18", "18 Estate Road, Paarl"),
          crewCard("2", "Tech B", "Service", "Paarl", "CAPE ESTATES PAARL (Pty) Ltd", "Paarl Estate", "32", "32 Estate Road, Paarl"),
        ]}
        levels={[
          { key: "in", name: "Indoor cassettes", detail: "0 in stock · 1 needed this week", short: 1, href: ADMIN_HOME_ROUTES.stock },
          { key: "cu", name: "Copper pipe", detail: "12 in stock · 6 m needed this week", short: null, href: ADMIN_HOME_ROUTES.stock },
        ]}
        orders={[
          { key: "in", label: "1 × Indoor cassette", detail: "For booked installations", href: ADMIN_HOME_ROUTES.stock },
          { key: "out", label: "1 × Outdoor unit", detail: "For booked installations", href: ADMIN_HOME_ROUTES.stock },
        ]}
        slices={cashProjectionSlices(cased ? cased.counts : harnessCounts)}
        poolOnHand="R71 000"
        expectOpen={sp.get("expect") === "1"}
        invoices={[{ id: "d1", label: "DEMO-D1 · Demo client A" }]}
        onAddExpected={async () => undefined}
        onExpectedStatus={async () => undefined}
        onSlice={(s) => navigate(s.figure.actionHref)}
        onSliceInfo={() => navigate(ADMIN_HOME_ROUTES.reviewSend)}
        onReview={() => navigate(ADMIN_HOME_ROUTES.reviewSend)}
        onInvoice={() => navigate(ADMIN_HOME_ROUTES.reviewSend)}
      />
    );
    body = frosted ? (
      <div className="fd-stage" data-testid="fd-stage" style={{ minHeight: "100vh" }}>
        <div className="fd-canvas" data-testid="home-dashboard" style={{ position: "relative" }}>
          {dash}
          <div className="fd-ops">{ops}</div>
        </div>
      </div>
    ) : ops;
  }
  return (
    <div style={{ minHeight: "100vh", background: "#e9e7e4" }} data-testid={`harness-${view}`}>
      <Bar title={title} tech={view.startsWith("tech")} dark={dark} />
      {menuOpen && (
        <div data-testid="harness-menu" style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(8,16,28,.45)" }} onClick={() => setMenuOpen(false)}>
          <aside className="v8-richer-halo v8-drawer" data-testid="harness-drawer" aria-label="Side menu" onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: 280, padding: 16, color: "#fff" }}>
            <div className="v8-mark">Field Lynk</div>
            <nav aria-label="Main" style={{ display: "grid", gap: 6, marginTop: 16 }}>
              {(view.startsWith("admin") || frostedHome ? ADMIN_NAV : view.startsWith("tech") ? ["Today", "Schedule", "Earnings"] : SALES_NAV).map((label) => (
                <div key={label} className={label === "Home" ? "v8-nav is-active" : "v8-nav"} data-testid={label === "Live map" ? "v8-live-map" : undefined} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40 }}>
                  {label === "Live map" ? <MapIcon className="h-4 w-4" aria-hidden="true" /> : null}{label}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}
      <div style={{ display: "flex", minHeight: "calc(100vh - 4.5rem)" }}>
        {tablet && <Side items={view.startsWith("admin") || frostedHome ? ADMIN_NAV : view.startsWith("tech") ? ["Today", "Schedule", "Earnings"] : SALES_NAV} />}
        <div style={{ flex: 1, minWidth: 0, maxWidth: phone && !frostedHome ? 430 : undefined, margin: phone && !frostedHome ? "0 auto" : undefined }}>
          {frostedHome ? body : <RoleMapFrame map={sp.get("map") === "1"}>{body}</RoleMapFrame>}
        </div>
      </div>
    </div>
  );
}
