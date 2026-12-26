import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MaterialCheck, MaterialLine, StockLevel, StockOrder } from "@/lib/materialCheck";
import { checkSummary } from "@/lib/materialCheck";
import type { CashSlice } from "@/lib/roleHome";
import { ADMIN_HOME_ROUTES } from "@/lib/roleHome";
import type { YardHomeModel } from "@/lib/yardView";
import { Chip, Glass, IntroCard, InvoiceBanner, RowLink } from "./chrome";
import { HomeRowPeek } from "./HomeRowPeek";
import type { HomeRowDetail } from "@/lib/homeRowPlace";
import { OpenLeadsCard, type OpenLeadActions } from "./OpenLeadsCard";
import { OpenLeadFollowUpTodo } from "./OpenLeadFollowUpTodo";
import { YardHome, YardMoneyStrip, YardWork } from "./YardHome";
import { ExpectedMoneyBand, type ExpectedDraft, type InvoiceChoice } from "./ExpectedMoneyBand";
import type { ExpectedPicture } from "@/lib/expectedMoney";
import { fmtHomeRand } from "@/lib/adminHomeCount";
import type { UnitShortageRow } from "@/lib/jobPurchaseOrder";
import { StockOrdersCard } from "@/components/purchasing/StockOrdersCard";
import { HomeKpiStrip } from "./HomeKpiStrip";
import { homeDaySummary, type HomeKpi } from "@/lib/homeKpis";
import { expectedMoneyBreakdown, openLeadsBreakdown, simpleBreakdown, stockBreakdown } from "@/lib/homeCardBreakdown";
import { HomeCardPeek } from "./HomeCardPeek";
import { HomeSourceSheet } from "./HomeSourceSheet";

const quietLink = { color: "inherit", textDecoration: "none" } as const;

export interface HomeJob {
  id: string;
  href: string;
  time: string;
  type: string;
  area: string;
  client: string;
  check: MaterialCheck | null;
}

export interface HomeAppointment {
  id: string;
  href: string;
  time: string;
  type: string;
  place: string;
  chip?: { label: string; tone: "neutral" | "tech" } | null;
}

export interface BookedJob {
  id: string;
  href: string;
  when: string;
  type: string;
  client: string;
  area: string;
  tech?: string | null;
}

export interface TodayCrew {
  id: string;
  href: string;
  who: string;
  type: string;
  where: string;
  client: string;
  place?: string | null;
  detail?: HomeRowDetail | null;
}

function SummaryChip({ check }: { check: MaterialCheck | null }) {
  if (!check) return null;
  const s = checkSummary(check);
  if (!s) return null;
  return <Chip tone={s.tone}>{s.label}</Chip>;
}

export function MaterialBlock({ check, quoteHref }: { check: MaterialCheck; quoteHref?: string | null }) {
  if (!check.show) return null;
  const picked = check.lines.filter((l) => l.status === "ready").length;
  const counted = check.lines.filter((l) => l.status === "ready" || l.status === "to_pick").length;
  return (
    <Glass testId="material-check">
      <div className="rh-head">
        <h2>Material check</h2>
        {counted > 0 && <span className="rh-muted">{picked} of {counted} ready</span>}
      </div>
      {check.lines.map((l) => <MaterialRow key={l.id} line={l} fallbackHref={quoteHref} />)}
    </Glass>
  );
}

function MaterialRow({ line, fallbackHref }: { line: MaterialLine; fallbackHref?: string | null }) {
  if (line.status === "note") return <p className="rh-note" data-testid="material-note">{line.label}</p>;
  const href = line.href || fallbackHref;
  const body = (
    <>
      <span>{line.label}</span>
      {line.status === "ready" && <Chip>Ready</Chip>}
      {line.status === "to_pick" && <Chip tone="warn">To pick</Chip>}
      {line.status === "unspecified" && <Chip tone="warn">Not specified</Chip>}
      {line.status === "stock_unknown" && <Chip tone="neutral">Stock not loaded</Chip>}
    </>
  );
  if (!href) return <div className="rh-material" data-testid={`material-${line.id}`}>{body}</div>;
  return <Link to={href} className="rh-material" data-testid={`material-${line.id}`}>{body}</Link>;
}

export function TechHomeScreen({ eyebrow, title, jobs }: { eyebrow: string; title: string; jobs: HomeJob[] }) {
  return (
    <div data-testid="role-tech-home">
      <IntroCard eyebrow={eyebrow} title={title} />
      <Glass>
        <div className="rh-head"><h2>Today’s jobs</h2><span className="rh-count">{jobs.length}</span></div>
        {jobs.length === 0 && <p className="rh-muted">No jobs today.</p>}
        {jobs.map((j, i) => {
          const inner = (
            <>
              <div className="rh-time">{j.time} <span>· {j.type}</span></div>
              <h3>{j.area}</h3>
              <div className="rh-muted">{j.client}</div>
              <SummaryChip check={j.check} />
            </>
          );
          const peek = simpleBreakdown(j.client, [{ label: "When", value: j.time }, { label: "Work", value: j.type }, { label: "Place", value: j.area }]);
          if (i === 0) {
            return (
              <Glass key={j.id} as="div" className="rh-nest" radius={14} testId="tech-job-first">
                <HomeCardPeek breakdown={peek}>
                  <RowLink to={j.href} testId="tech-job-row">{inner}</RowLink>
                </HomeCardPeek>
              </Glass>
            );
          }
          return (
            <HomeCardPeek key={j.id} breakdown={peek}>
              <RowLink to={j.href} testId="tech-job-row">{inner}</RowLink>
            </HomeCardPeek>
          );
        })}
      </Glass>
    </div>
  );
}

export function JobIntro({
  kicker,
  title,
  sub,
  eyebrow,
  headline,
  meta,
}: {
  kicker: string;
  title: string;
  sub: string;
  eyebrow: string;
  headline: string;
  meta: string[];
}) {
  return (
    <>
      <Glass as="div" tone="warm" className="rh-intro" radius={17}>
        <div className="rh-eyebrow">{kicker}</div>
        <h1 style={{ fontSize: 26 }}>{title}</h1>
        <div className="rh-muted">{sub}</div>
      </Glass>
      <Glass tone="warm" testId="job-intro">
        <div className="rh-label">{eyebrow}</div>
        <div className="rh-big">{headline}</div>
        {meta.filter(Boolean).map((line) => <div key={line} className="rh-muted">{line}</div>)}
      </Glass>
    </>
  );
}

export function ContactAddress({
  client,
  phone,
  address,
  navHref,
}: {
  client: string;
  phone?: string | null;
  address?: string | null;
  navHref?: string | null;
}) {
  return (
    <>
      <Glass>
        <div className="rh-label">Contact details</div>
        <div className="rh-big" style={{ fontSize: 22 }}>{client}</div>
        <div className="rh-muted">{phone || "No number on this job"}</div>
        {phone ? <a className="rh-btn secondary" style={{ marginTop: 12 }} href={`tel:${phone}`}>Call client</a> : <span className="rh-btn secondary" style={{ marginTop: 12, opacity: .6 }}>Call client</span>}
      </Glass>
      <Glass>
        <div className="rh-label">Address</div>
        <div className="rh-big" style={{ fontSize: 22 }}>{address || "No address on this job"}</div>
        {navHref ? <a className="rh-btn secondary" style={{ marginTop: 12 }} href={navHref} target="_blank" rel="noreferrer">Navigate →</a> : null}
      </Glass>
    </>
  );
}

export function ImagesBlock({ description, photos }: { description?: string | null; photos?: { url: string; label: string }[] }) {
  const [open, setOpen] = useState(true);
  return (
    <Glass>
      <button type="button" className="rh-head" style={{ width: "100%", background: "none", border: 0 }} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <h2>Images &amp; description</h2>
        <span className="rh-arrow">{open ? "⌃" : "⌄"}</span>
      </button>
      {open && (
        <>
          <div className="rh-thumbs">
            {(photos && photos.length ? photos : [{ url: "", label: "Indoor position" }, { url: "", label: "Outdoor position" }]).slice(0, 2).map((p) => (
              <div key={p.label} className="rh-thumb">{p.url ? <img src={p.url} alt={p.label} /> : p.label}</div>
            ))}
          </div>
          <p className="rh-muted">{description || "No description on this job."}</p>
        </>
      )}
    </Glass>
  );
}

export function TechJobScreen(props: {
  type: string;
  client: string;
  area: string;
  when: string;
  duration?: string | null;
  phone?: string | null;
  address?: string | null;
  navHref?: string | null;
  check: MaterialCheck;
  quoteHref?: string | null;
  description?: string | null;
  photos?: { url: string; label: string }[];
  onLogParts: () => void;
  onComplete: () => void;
  completeDisabled?: boolean;
}) {
  return (
    <div data-testid="role-tech-job">
      <JobIntro
        kicker="Today’s jobs"
        title={props.type}
        sub={`${props.client} · ${props.area}`}
        eyebrow="This is your job"
        headline={props.when}
        meta={[`${props.type} · ${props.area}`, props.client, props.duration || ""].filter(Boolean)}
      />
      <ContactAddress client={props.client} phone={props.phone} address={props.address} navHref={props.navHref} />
      <MaterialBlock check={props.check} quoteHref={props.quoteHref} />
      <ImagesBlock description={props.description} photos={props.photos} />
      <div className="rh-actions">
        <button type="button" className="rh-btn secondary" onClick={props.onLogParts} data-testid="log-parts">Log parts</button>
        <button type="button" className="rh-btn" onClick={props.onComplete} disabled={props.completeDisabled} data-testid="job-complete">Job complete</button>
      </div>
    </div>
  );
}

export function SalesHomeScreen({
  eyebrow, title, appointments, booked,
}: {
  eyebrow: string;
  title: string;
  appointments: HomeAppointment[];
  booked: BookedJob[];
}) {
  return (
    <div data-testid="role-sales-home">
      <IntroCard eyebrow={eyebrow} title={title} />
      <Glass>
        <div className="rh-head"><h2>Today’s appointments</h2><span className="rh-count">{appointments.length}</span></div>
        {appointments.length === 0 && <p className="rh-muted">No appointments today.</p>}
        {appointments.map((a) => (
          <HomeCardPeek key={a.id} breakdown={simpleBreakdown(a.type, [{ label: "When", value: a.time }, { label: "Where", value: a.place }, a.chip ? { label: a.chip.label } : null].filter(Boolean) as { label: string; value?: string }[])}>
            <RowLink to={a.href} testId="sales-appointment">
              <b>{a.time} · {a.type}</b>
              <div className="rh-muted">{a.place}</div>
              {a.chip && <Chip tone={a.chip.tone}>{a.chip.label}</Chip>}
            </RowLink>
          </HomeCardPeek>
        ))}
      </Glass>
      <Glass>
        <div className="rh-head"><h2>Jobs booked under your name</h2><span className="rh-count">{booked.length}</span></div>
        {booked.length === 0 && <p className="rh-muted">Jobs you booked or are assigned to show here.</p>}
        {booked.map((j) => (
          <HomeCardPeek key={j.id} breakdown={simpleBreakdown(j.client, [{ label: "When", value: j.when }, { label: "Work", value: j.type }, { label: "Place", value: j.area }, { label: "Technician", value: j.tech || "No technician yet" }])}>
            <RowLink to={j.href} testId="sales-booked-job">
              <b>{j.when} · {j.type}</b>
              <div className="rh-muted">{j.client} · {j.area}</div>
              <Chip tone="tech">{j.tech || "No technician yet"}</Chip>
            </RowLink>
          </HomeCardPeek>
        ))}
      </Glass>
    </div>
  );
}

export function SalesJobScreen(props: {
  type: string;
  client: string;
  area: string;
  when: string;
  duration?: string | null;
  tech?: string | null;
  phone?: string | null;
  address?: string | null;
  navHref?: string | null;
  check: MaterialCheck;
  quoteHref: string;
  description?: string | null;
  photos?: { url: string; label: string }[];
}) {
  return (
    <div data-testid="role-sales-job">
      <JobIntro
        kicker="Booked jobs"
        title={props.type}
        sub={`${props.client} · ${props.area}`}
        eyebrow="This is your job"
        headline={props.when}
        meta={[
          `${props.type} · ${props.area}`,
          props.client,
          [props.duration, props.tech ? `Assigned technician: ${props.tech}` : "No technician yet"].filter(Boolean).join(" · "),
        ]}
      />
      <ContactAddress client={props.client} phone={props.phone} address={props.address} navHref={props.navHref} />
      <MaterialBlock check={props.check} quoteHref={props.quoteHref} />
      <ImagesBlock description={props.description} photos={props.photos} />
      <Link to={props.quoteHref} className="rh-btn" data-testid="open-quote">Open quote →</Link>
    </div>
  );
}

function CompanyGreeting({ eyebrow, title, companyName, summary }: { eyebrow: string; title: string; companyName?: string | null; summary?: string }) {
  return (
    <Glass as="div" tone="warm" className="rh-intro" radius={17} testId="role-greeting">
      <div className="yard-greet">
        <div>
          {eyebrow ? <div className="rh-eyebrow">{eyebrow}</div> : null}
          <h1>{title}</h1>
          {summary ? <p className="rh-summary" data-testid="home-day-summary">{summary}</p> : null}
        </div>
        <div className="yard-co">
          {companyName ? <b>{companyName}</b> : null}
          <span>Company overview</span>
        </div>
      </div>
    </Glass>
  );
}

function FollowOnLists({ model, hideJobsBeingDone = false }: { model: YardHomeModel; hideJobsBeingDone?: boolean }) {
  const jobs = model.stages.flatMap((stage) => stage.jobs);
  if (hideJobsBeingDone) return null;
  return (
    <Glass testId="jobs-being-done-section">
      <div className="rh-head">
        <h2>Jobs being done</h2>
        <span className="rh-count" data-testid="jobs-being-done-count">{jobs.length}</span>
      </div>
      {jobs.length === 0 && <p className="rh-muted" data-testid="jobs-being-done-empty">There are no jobs being done today.</p>}
      {jobs.map((job) => (
        <RowLink key={job.id} to={job.href} testId="jobs-being-done-row">
          <HomeRowPeek detail={job.detail}>
            <b>{job.customer} · {job.type}</b>
            {job.place && job.place !== job.area && <div className="rh-sub" data-testid="job-place">{job.place}</div>}
          </HomeRowPeek>
          {job.area && <div className="rh-muted">{job.area}</div>}
          <div className="rh-muted">{job.when} · {job.assignee}</div>
          <div className="rh-muted">{job.status}</div>
        </RowLink>
      ))}
    </Glass>
  );
}

function scrollToWork(event: { preventDefault: () => void }) {
  const el = document.getElementById("work-in-motion");
  if (!el) return;
  event.preventDefault();
  if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
}

function scrollToOpenLeads(event: { preventDefault: () => void }) {
  const el = document.querySelector("[data-testid='open-leads-section']");
  if (!el) return;
  event.preventDefault();
  if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
}

function openLeadsSummary(count: number): string {
  if (count === 0) return "There are no open leads.";
  return count === 1 ? "1 lead still open" : `${count} leads still open`;
}

/** Frosted Admin Home: Expected money as a card in the grid, beside Stock orders this week. Same add form and Received / Cancel controls as before. */
function ExpectedMoneyCard({
  picture, invoices, startOpen, onAdd, onStatus,
}: {
  picture: ExpectedPicture;
  invoices?: InvoiceChoice[];
  startOpen?: boolean;
  onAdd?: (draft: ExpectedDraft) => Promise<void>;
  onStatus?: (id: string, status: "received" | "cancelled") => Promise<void>;
}) {
  const rows = picture.rows;
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const [listOpen, setListOpen] = useState(!!startOpen);
  useEffect(() => {
    if (!listOpen) return;
    const list = document.querySelector("[data-testid='expected-list']");
    if (list && typeof list.scrollIntoView === "function") list.scrollIntoView({ block: "nearest" });
  }, [listOpen]);
  return (
    <Glass testId="expected-money-card">
      <div className="rh-head">
        <HomeCardPeek breakdown={expectedMoneyBreakdown(rows, fmtHomeRand(total))}>
          <button type="button" className="home-card-open" data-testid="expected-money-open" onClick={() => setListOpen(true)}>
            <h2>Expected money</h2>
          </button>
        </HomeCardPeek>
        <span className="rh-count" data-testid="expected-money-count">{rows.length}</span>
      </div>
      {rows.length > 0 ? (
        <HomeCardPeek breakdown={expectedMoneyBreakdown(rows, fmtHomeRand(total))}>
          <button type="button" className="pool-on-hand home-card-open" data-testid="expected-money-summary" onClick={() => setListOpen(true)}>Expected in <b>{fmtHomeRand(total)}</b></button>
        </HomeCardPeek>
      ) : null}
      <div className="rh-muted">Deposits, finals and other money you expect to come in</div>
      {rows.length === 0 && <p className="rh-muted" data-testid="expected-money-empty">Nothing expected yet.</p>}
      <div className="expected-money-card-body">
        <ExpectedMoneyBand
          key={listOpen ? "expected-open" : "expected-shut"}
          picture={picture}
          invoices={invoices}
          startOpen={listOpen}
          onAdd={onAdd}
          onStatus={onStatus}
          showTiles={false}
        />
      </div>
    </Glass>
  );
}

export function AdminHomeScreen({
  eyebrow, title, companyName, invoice, crew, levels, orders, unitRows, stockCount, onCreatePo, onReviewPo, busyJobId,
  slices, model, modelLoading, onSlice, onSliceInfo, onReview, onInvoice, leadActions,
  jobsHref = ADMIN_HOME_ROUTES.jobs,
  bookHref = ADMIN_HOME_ROUTES.bookJob,
  mapHref = ADMIN_HOME_ROUTES.map,
  stockHref = ADMIN_HOME_ROUTES.stock,
  poolOnHand,
  invoices,
  expectOpen,
  onAddExpected,
  onExpectedStatus,
  startPanel,
  kpis,
  hideGreeting = false,
  hideJobsBeingDone = false,
}: {
  eyebrow: string;
  title: string;
  companyName?: string | null;
  invoice: { count: number; total: string } | null;
  crew: TodayCrew[];
  levels: StockLevel[];
  orders: StockOrder[];
  unitRows?: UnitShortageRow[];
  stockCount?: number;
  onCreatePo?: (jobId: string) => void;
  onReviewPo?: (jobId: string) => void;
  busyJobId?: string | null;
  slices: CashSlice[];
  model: YardHomeModel | null;
  modelLoading?: boolean;
  onSlice: (s: CashSlice) => void;
  onSliceInfo?: (s: CashSlice) => void;
  onReview: () => void;
  onInvoice: () => void;
  leadActions?: OpenLeadActions;
  jobsHref?: string;
  bookHref?: string;
  mapHref?: string;
  stockHref?: string;
  poolOnHand?: string | null;
  invoices?: InvoiceChoice[];
  expectOpen?: boolean;
  onAddExpected?: (draft: ExpectedDraft) => Promise<void>;
  onExpectedStatus?: (id: string, status: "received" | "cancelled") => Promise<void>;
  /** Harness only: open this money row on first paint. */
  startPanel?: "cash" | "deposits" | "finals" | "liabilities";
  /** Design 02 KPI strip. Tiles with no data source are left out by deriveHomeKpis. */
  kpis?: HomeKpi[];
  /** v7 frosted Home shows its own greeting above, so the day title card is left out. */
  hideGreeting?: boolean;
  /** v7 frosted Home already shows the compact Jobs row, so the "Jobs being done" list is left out. */
  hideJobsBeingDone?: boolean;
}) {
  const jobsKpi = kpis?.find((k) => k.key === "jobs");
  const stripKpis = kpis?.filter((k) => k.key !== "jobs") ?? [];
  const [jobsOpen, setJobsOpen] = useState(false);
  return (
    <div data-testid="role-admin-home" className="home-fit">
      {!hideGreeting && <CompanyGreeting eyebrow={eyebrow} title={title} companyName={companyName} summary={kpis ? homeDaySummary(kpis) : undefined} />}
      {/* Jobs today lives on the Jobs being done today card, so the small tile is left out of the strip. */}
      {stripKpis.length > 0 && <HomeKpiStrip kpis={stripKpis} />}
      {/* Frosted Home: the orange ready-to-invoice banner repeated the "Ready to invoice" KPI tile, which opens the same draft list (Johan 19 Dec 2026). */}
      {!hideJobsBeingDone && invoice && invoice.count > 0 && <InvoiceBanner count={invoice.count} total={invoice.total} onReview={onReview} onOpen={onInvoice} />}
      {model ? (
        <YardMoneyStrip model={model} invoices={invoices} expectOpen={expectOpen} onAddExpected={onAddExpected} onExpectedStatus={onExpectedStatus} startPanel={startPanel} hideLeadsCount hideJobsCount={hideJobsBeingDone} hideExpectedAdd={hideJobsBeingDone} />
      ) : (
        <p className="rh-muted" data-testid="home-money-loading">{modelLoading ? "Loading…" : "These figures could not be loaded."}</p>
      )}
      <div className="rh-grid">
        <Glass className="rh-card rh-span" testId="today-jobs-card">
          <div className="rh-head">
            <Link to={jobsHref} data-testid="today-jobs-heading" style={quietLink}><h2>Jobs being done today</h2></Link>
            <span className="home-job-tools">
              <a href="#work-in-motion" data-testid="open-yard-view" className="home-yard-link" onClick={scrollToWork}>Yard view</a>
              <span className="rh-count">{jobsKpi?.value ?? crew.length}</span>
            </span>
          </div>
          {jobsKpi && (
            <HomeCardPeek breakdown={simpleBreakdown("Jobs being done today", [{ label: "Today", value: jobsKpi.value }, { label: jobsKpi.sub }, ...crew.slice(0, 5).map((c) => ({ label: `${c.who} · ${c.type}`, value: c.client }))])}>
              <Link to={jobsKpi.href} className="home-jobs-today-figure home-card-open" data-testid="jobs-today-figure" style={quietLink} onClick={(event) => { event.preventDefault(); setJobsOpen(true); }}>
                <b>{jobsKpi.value}</b>
                <span className="rh-muted">{jobsKpi.sub}</span>
              </Link>
            </HomeCardPeek>
          )}
          <Link to={mapHref} className="rh-muted" data-testid="who-is-where" style={quietLink}>{crew.length} on site · who is where</Link>
          {crew.length === 0 && <div className="home-empty" data-testid="home-today-empty">{!jobsKpi && <p className="rh-muted">Nothing booked today.</p>}<p className="rh-muted" style={{ fontSize: 13 }}>No jobs are scheduled for today. <Link to={jobsHref} style={{ color: "#157098", fontWeight: 600 }}>Open Jobs to book one</Link></p></div>}
          {crew.slice(0, 5).map((c) => (
            <RowLink key={c.id} to={c.href} testId="admin-today-job">
              <b>{c.who} · {c.type}</b>
              <HomeRowPeek detail={c.detail}>
                <div className="rh-muted">{c.where} · {c.client}</div>
                {c.place && c.place !== c.where && c.place !== c.client && <div className="rh-sub" data-testid="today-job-place">{c.place}</div>}
              </HomeRowPeek>
            </RowLink>
          ))}
          {crew.length > 5 && <Link to={jobsHref} className="rh-muted">View all {crew.length} jobs →</Link>}
          {model && (
            <HomeCardPeek breakdown={openLeadsBreakdown(model.openLeadRows)}>
              <a href="#open-leads" className="home-open-leads-summary" data-testid="home-open-leads-summary" onClick={scrollToOpenLeads}>
                <span>
                  <b>Open leads</b>
                  <span className="rh-muted">{openLeadsSummary(model.openLeadRows.length)}</span>
                </span>
                <span className="rh-count">{model.openLeadRows.length}</span>
              </a>
            </HomeCardPeek>
          )}
          <Link to={bookHref} className="rh-btn" data-testid="book-today-job" style={{ marginTop: 8 }}>Book a job</Link>
        </Glass>
        {model && (
          <div className="rh-span" id="open-leads">
            <OpenLeadFollowUpTodo
              rows={model.openLeadRows}
              onSend={leadActions?.onFollowUpSend}
              onLoadEmail={leadActions?.onFollowUpEmail}
              onLoadContact={leadActions?.onFollowUpContact}
            />
            <OpenLeadsCard rows={model.openLeadRows} actions={leadActions} warnDays={model.warnAfterDays} />
          </div>
        )}
        <Glass testId="material-stock-levels">
          <HomeCardPeek breakdown={stockBreakdown(levels, poolOnHand)}>
            <Link to={stockHref} data-testid="stock-levels-heading" style={quietLink}><h2>Material &amp; stock levels</h2></Link>
          </HomeCardPeek>
          {poolOnHand && (
            <HomeCardPeek breakdown={stockBreakdown(levels, poolOnHand)}>
              <Link to={stockHref} className="pool-on-hand home-card-open" data-testid="pool-on-hand" style={quietLink}>Materials pool <b>{poolOnHand}</b></Link>
            </HomeCardPeek>
          )}
          <div className="rh-muted">On hand against what this week’s checks need</div>
          {levels.length === 0 && <p className="rh-muted">No quoted materials to compare yet.</p>}
          {levels.slice(0, 6).map((l) => (
            <Link key={l.key} to={l.href} className="rh-material" data-testid="stock-level">
              <span><b style={{ display: "block" }}>{l.name}</b><span className="rh-muted">{l.detail}</span></span>
              {l.short != null && l.short > 0 && <Chip tone="warn">{l.short} short</Chip>}
            </Link>
          ))}
        </Glass>
        <StockOrdersCard
          orders={orders}
          unitRows={unitRows}
          count={stockCount}
          stockHref={stockHref}
          onCreate={onCreatePo}
          onReview={onReviewPo}
          busyJobId={busyJobId}
        />
        {/* "Cash flow projection" repeated the deposits, finals and waiting money already shown in the two cash-flow cards above (Johan 19 Dec 2026: no duplication on Home). */}
        {/* Frosted Home: "Add expected money" sat alone above the grid; it now lives in its own card beside Stock orders this week (Johan 19 Dec 2026). */}
        {hideJobsBeingDone && model && (
          <ExpectedMoneyCard
            picture={model.expected}
            invoices={invoices}
            startOpen={expectOpen}
            onAdd={onAddExpected}
            onStatus={onExpectedStatus}
          />
        )}
      </div>
      {model && <YardWork model={model} yardPageHref={ADMIN_HOME_ROUTES.yard} hideSalesLeads={hideJobsBeingDone} />}
      {model && <FollowOnLists model={model} hideJobsBeingDone={hideJobsBeingDone} />}
      {jobsOpen && jobsKpi && (
        <HomeSourceSheet
          title="Jobs being done today"
          breakdown={simpleBreakdown("Jobs being done today", [{ label: "Today", value: jobsKpi.value }, { label: jobsKpi.sub }, ...crew.map((c) => ({ label: `${c.who} · ${c.type}`, value: c.client }))])}
          href={jobsKpi.href}
          action="Open today's jobs"
          onClose={() => setJobsOpen(false)}
        >
          <ul className="yard-lines">
            {crew.map((c) => (
              <li key={c.id}><Link to={c.href}><span>{c.who} · {c.type}</span><b>{c.client}</b></Link></li>
            ))}
            {crew.length === 0 && <li className="rh-muted">Nothing booked today.</li>}
          </ul>
        </HomeSourceSheet>
      )}
    </div>
  );
}

/** The living picture that used to be admin Home. Its own page now. */
export function YardViewScreen({
  eyebrow, title, companyName, invoice, model, loading, error, onReview, onInvoice,
  invoices, expectOpen, onAddExpected, onExpectedStatus,
}: {
  eyebrow: string;
  title: string;
  companyName?: string | null;
  invoice: { count: number; total: string } | null;
  model: YardHomeModel | null;
  loading?: boolean;
  error?: boolean;
  onReview: () => void;
  onInvoice: () => void;
  invoices?: InvoiceChoice[];
  expectOpen?: boolean;
  onAddExpected?: (draft: ExpectedDraft) => Promise<void>;
  onExpectedStatus?: (id: string, status: "received" | "cancelled") => Promise<void>;
}) {
  return (
    <div data-testid="role-yard-view">
      <CompanyGreeting eyebrow={eyebrow} title={title} companyName={companyName} />
      {invoice && invoice.count > 0 && <InvoiceBanner count={invoice.count} total={invoice.total} onReview={onReview} onOpen={onInvoice} />}
      {model && (
        <YardHome model={model} invoices={invoices} expectOpen={expectOpen} onAddExpected={onAddExpected} onExpectedStatus={onExpectedStatus} />
      )}
      {!model && loading && <p className="rh-muted" data-testid="yard-loading">Loading the yard…</p>}
      {!model && error && <p className="rh-muted" data-testid="yard-error">The yard could not load.</p>}
    </div>
  );
}
