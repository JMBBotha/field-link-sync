import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supplierDocHref } from "@/lib/recordLinks";
import { ArrowLeft, Map as MapIcon, Plus, Loader2, Camera, FileText, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatRand } from "@/utils/formatRand";
import { useToast } from "@/hooks/use-toast";
import { useProjectDetail, useInvalidateProject, clientName, db } from "@/hooks/useProjectTracker";
import { deriveSiteProgress } from "@/lib/siteProgress";
import { SiteProgressBlock, siteBadgeClass } from "@/components/projects/SiteProgressBlock";
import { houseStatus, houseReminders, primaryInvoice, phaseFor, phaseLabel, stageLabel, showNoInvoice, STATUS_META, STATUS_ORDER, STEP_SHORT, DEFAULT_STEPS, type HouseStatus, type HouseMoney, type HousePhotos, type HouseDocs, type ProjectHouse } from "@/lib/projectTracker";
import HouseDrawer from "./HouseDrawer";
import { loadFirstFitBoard, type HouseFitBadge } from "@/lib/firstFitApi";
import { ISSUE_LABEL } from "@/lib/firstFit";
import { useRole } from "@/hooks/useRole";
import PhaseEditor from "./PhaseEditor";
import SiteMap from "./SiteMap";
import { ProjectExpectCard } from "@/components/expected/PayExpectCards";
import { HouseExpectedDates } from "@/components/projects/HouseExpectedDates";

const ORDER: HouseStatus[] = STATUS_ORDER;

export default function ProjectView({ projectId, backTo }: { projectId: string; backTo?: { to: string; label: string } }) {
  const { isAdmin, isDispatcher } = useRole();
  const showDocs = isAdmin || isDispatcher; // supplier docs: office only (DB enforces too via sjd_ok)
  const { data, isLoading, error } = useProjectDetail(projectId);
  const invalidate = useInvalidateProject();
  useEffect(() => {
    const onSaved = () => invalidate(projectId);
    window.addEventListener("site-progress-saved", onSaved);
    return () => window.removeEventListener("site-progress-saved", onSaved);
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const { toast } = useToast();
  const [tab, setTab] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const [openHouse, setOpenHouseRaw] = useState<string | null>(() => params.get("house"));
  // ?house=<id> deep link opens that house's drawer; keep the URL in step so Back/links work.
  const setOpenHouse = (id: string | null) => { setOpenHouseRaw(id); const n = new URLSearchParams(params); if (id) n.set("house", id); else n.delete("house"); setParams(n, { replace: true }); };
  const [filter, setFilter] = useState<HouseStatus | null>(null);
  const [newNo, setNewNo] = useState("");
  const [adding, setAdding] = useState(false);
  const [fitRev, setFitRev] = useState(0);
  const [fit, setFit] = useState<Record<string, HouseFitBadge>>({});
  useEffect(() => {
    let stop = false;
    loadFirstFitBoard(projectId).then((rows) => { if (!stop) setFit(rows); });
    return () => { stop = true; };
  }, [projectId, fitRev]);

  const phases = useMemo(() => [...(data?.phases || [])].sort((a, b) => a.sort_order - b.sort_order), [data]);
  const activeTab = tab ?? phases[0]?.id ?? "all";
  const enriched = useMemo(() => (data?.houses || []).map((h) => ({ h, phase: phaseFor(h, phases), status: houseStatus(h, data?.money[h.id]), money: data?.money[h.id] })), [data, phases]);
  const inTab = enriched.filter((e) => activeTab === "all" || e.phase === activeTab);
  const shown = filter ? inTab.filter((e) => e.status === filter) : inTab;
  const counts = ORDER.reduce((a, s) => ({ ...a, [s]: inTab.filter((e) => e.status === s).length }), {} as Record<HouseStatus, number>);
  const tot = inTab.reduce((a, e) => ({ inv: a.inv + (e.money?.invoiced || 0), paid: a.paid + (e.money?.paid || 0) }), { inv: 0, paid: 0 });
  const unphased = enriched.filter((e) => !e.phase).length;

  if (isLoading) return <div className="p-4 space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64 w-full" /></div>;
  if (error || !data?.project) return <div className="p-6 text-sm text-muted-foreground">Project not found, or you don't have access.</div>;
  const p = data.project;

  const addHouse = async () => {
    const no = newNo.trim(); if (!no) return;
    setAdding(true);
    const { data: h, error } = await db.from("project_houses").insert({ project_id: p.id, company_id: p.company_id, house_no: no, po_number: p.po_number, make: p.default_make }).select("id, company_id").single();
    if (!error && h) await db.from("project_house_steps").insert(DEFAULT_STEPS.map((s) => ({ ...s, house_id: h.id, company_id: h.company_id })));
    setAdding(false);
    if (error) toast({ title: "Couldn't add house", description: error.message, variant: "destructive" });
    else { setNewNo(""); invalidate(p.id); }
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-7xl mx-auto" data-testid="project-view">
      {backTo && <Link to={backTo.to} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"><ArrowLeft className="h-4 w-4" /> {backTo.label}</Link>}
      <div className="rounded-2xl bg-[#136386] dark:bg-[#2B3138] p-4 text-white sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold sm:text-2xl">{p.name}</h1>
            <p className="mt-1 text-sm text-[#EAF6FC]">
              <Link to={`/admin/customers/${p.customer_id}`} className="underline-offset-2 hover:underline">{clientName(p.customers)}</Link>
              {p.po_number ? ` · PO ${p.po_number}` : ""} · {data.houses.length} houses
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-right">
            <div className="rounded-xl bg-white/10 px-3 py-2"><div className="text-caption uppercase tracking-wide text-[#EAF6FC]">Invoiced</div><div className="font-semibold">{formatRand(tot.inv)}</div></div>
            <div className="rounded-xl bg-white/10 px-3 py-2"><div className="text-caption uppercase tracking-wide text-[#EAF6FC]">Paid</div><div className="font-semibold">{formatRand(tot.paid)}</div></div>
          </div>
        </div>
      </div>

      {isAdmin && <ProjectExpectCard projectId={p.id} houseCount={data.houses.length} projectName={p.name} />}

      <div className="flex flex-wrap items-center gap-1.5" role="tablist">
        {phases.map((ph) => (
          <button key={ph.id} role="tab" aria-selected={activeTab === ph.id} onClick={() => setTab(ph.id)}
            className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium", activeTab === ph.id ? "bg-[#136386] text-white" : "bg-card border hover:border-[#29A9E1]")}>{phaseLabel(ph)}</button>))}
        <button role="tab" aria-selected={activeTab === "all"} onClick={() => setTab("all")} className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium", activeTab === "all" ? "bg-[#136386] text-white" : "bg-card border")}>All{unphased ? ` (${unphased} no phase)` : ""}</button>
        <button role="tab" aria-selected={activeTab === "map"} onClick={() => setTab("map")} className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium inline-flex items-center gap-1", activeTab === "map" ? "bg-[#136386] text-white" : "bg-card border")}><MapIcon className="h-4 w-4" /> Site map</button>
        <div className="ml-auto"><PhaseEditor project={p} phases={phases} onSaved={() => invalidate(p.id)} /></div>
      </div>

      {activeTab === "map" ? (
        <SiteMap items={enriched} onOpen={setOpenHouse} />
      ) : (<>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {ORDER.map((s) => (
            <button key={s} onClick={() => setFilter(filter === s ? null : s)} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1", filter === s && "ring-2 ring-[#29A9E1]")}>
              <span className={cn("h-2.5 w-2.5 rounded-sm", STATUS_META[s].dot)} /> {STATUS_META[s].label} <span className="text-muted-foreground">{counts[s]}</span>
            </button>))}
          <div className="ml-auto flex items-center gap-1.5">
            <Input value={newNo} onChange={(e) => setNewNo(e.target.value)} placeholder="House no" className="h-8 w-24" onKeyDown={(e) => e.key === "Enter" && addHouse()} />
            <Button size="sm" variant="outline" onClick={addHouse} disabled={adding || !newNo.trim()}>{adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add house</Button>
          </div>
        </div>
        {(() => { const r = inTab.flatMap((e) => houseReminders(e.h, e.money).map((x) => ({ ...x, e }))); return r.length ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950" data-testid="project-reminders">
            <div className="mb-1 font-semibold">Reminders ({r.length})</div>
            <ul className="space-y-0.5">{r.slice(0, 8).map((x, i) => <li key={i}><button className="hover:underline" onClick={() => setOpenHouse(x.e.h.id)}>House {x.e.h.house_no}: {x.text}</button></li>)}</ul>
          </div>) : null; })()}
        {shown.length === 0 ? <div className="rounded-2xl border p-8 text-center text-sm text-muted-foreground">No houses here yet.</div> : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" data-testid="house-grid">
            {shown.map(({ h, status, money }) => <HouseCard key={h.id} h={h} status={status} money={money} photos={data.photos?.[h.id]} docs={showDocs ? data.docs?.[h.id] : undefined} fit={fit[h.id]} onOpen={() => setOpenHouse(h.id)} />)}
          </div>)}
      </>)}

      <HouseDrawer house={data.houses.find((h) => h.id === openHouse) || null} money={openHouse ? data.money[openHouse] : undefined} photos={openHouse ? data.photos?.[openHouse] : undefined} docs={openHouse ? data.docs?.[openHouse] : undefined} showDocs={showDocs}
        phases={phases} onClose={() => setOpenHouse(null)} onSaved={() => { invalidate(p.id); setFitRev((n) => n + 1); }}
        projectName={data.project?.name} customerId={data.project?.customer_id} companyId={data.project?.company_id} canLogPast={isAdmin} />
    </div>
  );
}

export function HouseCard({ h, status, money, photos, docs, fit, onOpen, previewDates }: { h: ProjectHouse; status: HouseStatus; money?: HouseMoney; photos?: HousePhotos; docs?: HouseDocs; fit?: HouseFitBadge; onOpen: () => void; previewDates?: boolean }) {
  const inv = primaryInvoice(money);
  const rem = houseReminders(h, money)[0];
  const moneyLabel = stageLabel(status, money);
  const site = deriveSiteProgress({ steps: h.steps, total: money?.invoiced, paid: money?.paid });
  // Site badge follows the 3-stage progress; payment wording stays beside it when it says something different.
  const label = site.badge;
  const showMoneyLabel = moneyLabel !== label && status !== "not_started";
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && onOpen()} data-status={status} title={label}
      style={{ touchAction: "manipulation" }} data-testid="house-card"
      className={cn("cursor-pointer select-none rounded-xl border-[3px] bg-card p-2.5 text-left shadow-sm transition hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#29A9E1]", STATUS_META[status].ring)}>
      <button type="button" data-testid="house-open" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="block w-full text-left text-base font-semibold">House {h.house_no}</button>
      <div className="truncate text-xs text-muted-foreground">{[h.make, h.unit_sizes].filter(Boolean).join(" ") || "No units set"}</div>
      <span data-testid="stage-chip" data-site-badge={site.badge} className={cn("mt-1 inline-block rounded-md px-1.5 py-0.5 text-caption font-bold", siteBadgeClass(site.tone))}>{label}</span>
      {showMoneyLabel && <span data-testid="stage-money" className="mt-1 block truncate text-caption font-medium text-muted-foreground">{moneyLabel}</span>}
      <HouseExpectedDates money={money} preview={previewDates} />
      {fit?.live && <span data-testid="live-badge" className="ml-1 mt-1 inline-block rounded-md bg-emerald-600 px-1.5 py-0.5 text-caption font-bold text-white">Live</span>}
      {fit && (fit.points > 0 || fit.areas > 0) && <div data-testid="first-fit-progress" className="mt-1 text-caption text-muted-foreground">{fit.areas > 0 ? `${Math.min(fit.points, fit.areas)}/${fit.areas} areas` : `${fit.points} point${fit.points === 1 ? "" : "s"}`}{fit.pipeM ? ` · ${fit.pipeM} m` : ""}</div>}
      {fit?.alreadyInvoicedOn && <div data-testid="card-covered" className="mt-0.5 text-caption font-medium text-foreground">Already invoiced on {fit.alreadyInvoicedOn}</div>}
      {!fit?.alreadyInvoicedOn && fit?.unitsInvoiceNeeded && <div data-testid="card-units-needed" className="mt-0.5 text-caption font-medium text-foreground">Units invoice needed</div>}
      {!fit?.alreadyInvoicedOn && !fit?.unitsInvoiceNeeded && fit?.labourInvoice && <div data-testid="card-labour" className="mt-0.5 text-caption font-medium text-foreground">Labour invoiced on {fit.labourInvoice}</div>}
      {!fit?.alreadyInvoicedOn && !fit?.unitsInvoiceNeeded && fit?.depositOn && <div data-testid="card-deposit" className="mt-0.5 text-caption font-medium">Deposit · {ISSUE_LABEL[fit.depositState || "upcoming"]}</div>}
      {!fit?.alreadyInvoicedOn && !fit?.unitsInvoiceNeeded && fit?.balanceOn && <div data-testid="card-balance" className="text-caption font-medium">Balance · {fit.balanceEstimated ? "Estimated" : ISSUE_LABEL[fit.balanceState || "upcoming"]}</div>}
      {inv ? (
        <div className="mt-1 flex items-center justify-between gap-1 text-xs">
          <span className="text-muted-foreground">Invoice</span>
          <Link to={`/admin/invoices/${inv.id}`} onClick={(e) => e.stopPropagation()} data-testid="house-invoice-link" className="font-semibold text-[#157098] hover:underline">{inv.number || "draft"} ↗</Link>
        </div>) : showNoInvoice(status, money) && !fit?.alreadyInvoicedOn && !fit?.labourInvoice ? <div className="mt-1 text-xs text-red-600" data-testid="house-no-invoice">no invoice</div> : null}
      {money && <div className="truncate text-xs">{formatRand(money.paid)} / {formatRand(money.invoiced)} paid</div>}
      {photos && photos.jobs.length > 0 && (
        <Link to={`/admin/jobs/${(photos.jobs.find((j) => j.count) || photos.jobs[0]).id}#job-photos`} onClick={(e) => e.stopPropagation()} data-testid="house-photos-link"
          className="mt-0.5 inline-block text-xs font-medium text-[#157098] hover:underline"><Camera className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />{photos.count} photo{photos.count === 1 ? "" : "s"}</Link>)}
      {docs && docs.count > 0 && (docs.count === 1
        ? <Link to={supplierDocHref(docs.docs[0].id)} onClick={(e) => e.stopPropagation()} data-testid="house-docs-count" className="block text-xs font-medium text-[#157098] hover:underline"><FileText className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />1 supplier doc</Link>
        : <button type="button" data-testid="house-docs-count" onClick={(e) => { e.stopPropagation(); onOpen(); setTimeout(() => document.getElementById("house-docs")?.scrollIntoView({ behavior: "smooth" }), 300); }} className="block text-left text-xs font-medium text-[#157098] hover:underline"><FileText className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />{docs.count} supplier docs</button>)}
      {rem && <div data-testid="house-reminder" className="mt-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-caption font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200"><Bell className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />{rem.text}</div>}
      <SiteProgressBlock compact className="mt-1.5" houseId={h.id} steps={h.steps} total={money?.invoiced} paid={money?.paid} preview={previewDates} />
    </div>
  );
}
