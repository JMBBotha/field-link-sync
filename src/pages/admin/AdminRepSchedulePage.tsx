import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Filter, MapPin } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useV8Role } from "@/components/v8/V8Sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useToast } from "@/hooks/use-toast";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import {
  addDaysIso, addMonthsIso, blockStyle, daySummary, exportScheduleCsv, filterRepsForViewer,
  filterVisitsForViewer, fiveDayStrip, hourLabel, isClosedStatus, isInProgress, kindLabel,
  monthGrid, nowLabel, nowOffset, visitTitle, visitsOnDay, weekDates, type ScheduleRep, type ScheduleVisit, type VisitKind,
} from "@/lib/repSchedule";
import { type CommissionRollup } from "@/lib/repCommission";
import { mapsLink } from "@/lib/visits";
import { useRepSchedule } from "@/hooks/useRepSchedule";
import { useRepCommission } from "@/hooks/useRepCommission";
import { saveVisitSchedule, startVisit } from "@/lib/repScheduleSave";
import { useClashGuard } from "@/components/scheduling/ClashGuard";
import CreateLeadDialog from "@/components/CreateLeadDialog";
import CommissionStrip from "@/components/schedule/CommissionStrip";
import VisitEditPopover from "@/components/schedule/VisitEditPopover";
import VisitEditSheet from "@/components/schedule/VisitEditSheet";
import "@/components/schedule/repSchedule.css";
import InitialsAvatar from "@/components/shared/InitialsAvatar";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import { cardAccent, scheduleDurationProgress } from "@/lib/proportionalData";
import "@/styles/dataBars.css";

const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const HOUR_PX = 58;

export type ScheduleFixture = {
  today: string;
  role: "admin" | "owner" | "sales";
  userId: string;
  userName: string;
  reps: ScheduleRep[];
  visits: ScheduleVisit[];
  commission: CommissionRollup;
  commissionByRep?: Record<string, CommissionRollup>;
  forceDesktop?: boolean;
  forceMobile?: boolean;
  selectedRepId?: string | null;
  openVisitKey?: string | null;
};

export default function AdminRepSchedulePage({ fixture }: { fixture?: ScheduleFixture }) {
  const liveRole = useV8Role();
  const { user } = useAuth();
  const role = fixture?.role ?? liveRole;
  const userId = fixture?.userId ?? user?.id ?? "";
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const { toast } = useToast();
  const clash = useClashGuard();

  const today = fixture?.today ?? todayInJohannesburg();
  const [cursor, setCursor] = useState(params.get("date") && /^\d{4}-\d{2}-\d{2}$/.test(params.get("date")!) ? params.get("date")! : today);
  const week = weekDates(cursor);
  const weekStart = week[0];
  const live = useRepSchedule(weekStart);
  const [selectedRepId, setSelectedRepId] = useState<string | null>(fixture?.selectedRepId ?? (role === "sales" ? userId : null));
  const commission = useRepCommission(role === "sales" ? userId : selectedRepId);

  const reps = filterRepsForViewer(fixture?.reps ?? live.reps.data ?? [], { role, userId });
  const rawVisits = fixture?.visits ?? live.visits.data ?? [];
  const visits = filterVisitsForViewer(rawVisits, { role, userId, selectedRepId });
  const [kind, setKind] = useState<"all" | VisitKind>("all");
  const shown = kind === "all" ? visits : visits.filter((v) => v.kind === kind);
  const [selectedKey, setSelectedKey] = useState<string | null>(fixture?.openVisitKey ?? (fixture ? (shown.find((v) => v.date === cursor && v.status === "in_progress")?.key ?? shown.find((v) => v.date === cursor)?.key ?? null) : null));
  const selected = shown.find((v) => v.key === selectedKey) ?? null;
  const [bookOpen, setBookOpen] = useState(false);
  const [mapView, setMapView] = useState(false);
  const [layoutList, setLayoutList] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const now = new Date();

  useEffect(() => {
    if (role === "sales") setSelectedRepId(userId);
  }, [role, userId]);
  useEffect(() => {
    if (!fixture) return;
    const pick = fixture.openVisitKey
      ?? shown.find((v) => v.date === cursor && v.status === "in_progress")?.key
      ?? shown.find((v) => v.date === cursor)?.key
      ?? null;
    setSelectedKey(pick);
    // shown is rebuilt each render; key off the visit ids instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixture?.openVisitKey, cursor, shown.map((v) => v.key).join(",")]);

  const selectedRep = reps.find((r) => r.id === selectedRepId) ?? null;
  const rollup = fixture
    ? (selectedRepId && fixture.commissionByRep?.[selectedRepId]) || fixture.commission
    : commission.rollup;
  const stripTitle = selectedRep
    ? `${selectedRep.name} · Commission`
    : role === "sales"
      ? "My commission"
      : "All reps · Commission";

  const monthCells = useMemo(() => {
    const [y, m] = cursor.split("-").map(Number);
    return monthGrid(y, m - 1);
  }, [cursor]);

  const save = async (visit: ScheduleVisit, next: { start: string; end: string; notes: string; agentId?: string | null }) => {
    if (fixture) { setSelectedKey(null); return; }
    const agentId = next.agentId === undefined ? visit.agentId : next.agentId;
    if (agentId) {
      const ok = await clash.confirmBooking({
        profileId: agentId,
        date: visit.date,
        start: next.start,
        end: next.end,
        excludeJobId: visit.jobId,
        excludeLeadId: visit.leadId,
        entity: { type: visit.jobId ? "job" : "lead", id: visit.jobId || visit.leadId || "" },
      });
      if (!ok) return;
    }
    try {
      await saveVisitSchedule({ visit, date: visit.date, start: next.start, end: next.end, agentId, notes: next.notes });
      toast({ title: "Visit saved" });
      qc.invalidateQueries({ queryKey: ["rep-schedule"] });
      setSelectedKey(null);
    } catch (e) {
      toast({ title: "Could not save", description: e instanceof Error ? e.message : "Try again", variant: "destructive" });
    }
  };

  const exportCsv = () => {
    const blob = new Blob([exportScheduleCsv(shown, reps)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `field-rep-schedule-${weekStart}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const openMap = () => {
    if (role === "admin" || role === "owner") {
      navigate("/admin/map");
      return;
    }
    setMapView((v) => !v);
  };

  if (role === "tech") {
    return <p className="p-6 text-sm">Technicians use the field Today view.</p>;
  }

  const dayVisits = visitsOnDay(shown, cursor);
  const summary = daySummary(dayVisits);

  if ((fixture?.forceMobile || isMobile) && !fixture?.forceDesktop) {
    return (
      <div className="frs min-h-full bg-[#EEF2F5] pb-24 dark:bg-[#0B1626]" data-testid="rep-schedule-mobile">
        <div className="rounded-b-[28px] bg-[#136386] px-4 pb-4 pt-3 text-white dark:bg-[#2B3138]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[21px] font-extrabold">Today • {new Date(`${cursor}T12:00:00+02:00`).toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" })}</h1>
              <p className="mt-1 text-[13px] text-white/70">{summary.total} visits</p>
            </div>
            <span className="rounded-full border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold">{fixture?.userName || "Me"}</span>
          </div>
          {!commission.hide || fixture ? <CommissionStrip compact title="Commission" rollup={rollup} /> : null}
        </div>
        <div className="grid grid-cols-5 gap-2 px-4 pt-3">
          {fiveDayStrip(cursor).map((d) => {
            const dt = new Date(`${d}T12:00:00+02:00`);
            const on = d === cursor;
            return (
              <button key={d} type="button" className={`frs-day frs-tap ${on ? "on" : ""}`} onClick={() => setCursor(d)}>
                <span className={`text-[11px] font-semibold uppercase ${on ? "text-white" : "text-slate-500"}`}>{dt.toLocaleDateString("en-ZA", { weekday: "short" })}</span>
                <b className="text-lg">{dt.getUTCDate()}</b>
              </button>
            );
          })}
        </div>
        <div className="px-4 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <b>Today's Visits</b>
            <span className="text-xs font-semibold text-slate-500">{summary.done} done • {summary.inProgress} in progress • {summary.upcoming} upcoming</span>
          </div>
          {dayVisits.length === 0 && <p className="text-sm text-muted-foreground">No visits on this day.</p>}
          {dayVisits.map((v) => {
            const current = !isClosedStatus(v.status) && (isInProgress(v.status) || v.key === selectedKey);
            const maps = mapsLink({ lat: null, lng: null, address: v.address });
            const duration = scheduleDurationProgress(v.start, v.end);
            const accent = cardAccent({ selected: v.key === selectedKey, inProgress: isInProgress(v.status) });
            return (
              <div key={v.key} className="mb-2 grid grid-cols-[50px_1fr] gap-2">
                <div className="pt-3 text-right text-xs font-bold tabular-nums">{v.start}<small className="mt-0.5 block text-[10.5px] text-slate-400">{v.end}</small></div>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedKey(v.key)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedKey(v.key); } }}
                  data-accent={accent || undefined}
                  className="fl-data-card relative min-h-[44px] cursor-pointer overflow-hidden p-3 text-left"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-600 dark:bg-white/10 dark:text-slate-300">{kindLabel(v.kind)}</span>
                    {isInProgress(v.status) && <span className="ml-auto rounded-full bg-[#29A9E1] px-2 py-0.5 text-[10.5px] font-bold text-white">Now</span>}
                    {String(v.status).toLowerCase() === "completed" && <span className="ml-auto text-xs text-slate-500">Done</span>}
                  </div>
                  <b className="block text-sm">{v.customerName}</b>
                  <p className="mt-1 text-xs text-slate-500">{v.suburb || v.address}</p>
                  <div className="mt-2">
                    <ProportionalDataBar percent={duration.percent} label={duration.label} ariaLabel={duration.ariaLabel} accent={accent} />
                  </div>
                  {current && String(v.status).toLowerCase() !== "completed" && (
                    <div className="mt-2 flex gap-2">
                      {maps && <a href={maps} target="_blank" rel="noreferrer" className="frs-tap inline-flex min-h-11 items-center rounded-full border border-[#BFE3F6] bg-[#E8F5FC] px-3 text-xs font-semibold text-[#11658F]" onClick={(e) => e.stopPropagation()}>Navigate</a>}
                      <button
                        type="button"
                        className="frs-tap inline-flex min-h-11 items-center rounded-full bg-[#C2410C] px-3 text-xs font-semibold text-white"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (fixture) return;
                          try { await startVisit(v); toast({ title: "Visit started" }); qc.invalidateQueries({ queryKey: ["rep-schedule"] }); }
                          catch (err) { toast({ title: "Could not start visit", description: err instanceof Error ? err.message : "", variant: "destructive" }); }
                        }}
                      >
                        Start Visit
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {selected && (
          <VisitEditSheet
            visit={selected}
            onClose={() => setSelectedKey(null)}
            onSave={(next) => save(selected, next)}
          />
        )}
        {clash.dialog}
      </div>
    );
  }

  const monthLabel = new Date(`${cursor}T12:00:00+02:00`).toLocaleDateString("en-ZA", { month: "long", year: "numeric" });
  const nowTop = week.includes(today) ? nowOffset(now, 8, HOUR_PX) : null;

  return (
    <div className="frs v8-scope p-3 md:p-5" data-testid="rep-schedule-desktop">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Field Rep Schedule</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage site visits, installations, and service calls</p>
        </div>
        <button type="button" className="frs-primary" data-testid="book-site-visit" onClick={() => setBookOpen(true)}>+ Book Site Visit</button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="frs-pill" onClick={() => setFilterOpen((v) => !v)}><Filter className="h-4 w-4" />Filter</button>
        <button type="button" className="frs-pill" onClick={() => setCursor(today)}>Weekly</button>
        <button type="button" className="frs-pill" onClick={exportCsv}><Download className="h-4 w-4" />Export Schedule</button>
        <div className="ml-auto flex gap-2">
          <button type="button" className="frs-pill" data-testid="map-view" onClick={openMap}><MapPin className="h-4 w-4" />Map View</button>
          <button type="button" className="frs-pill" onClick={() => setLayoutList((v) => !v)}>Layout</button>
        </div>
      </div>
      {filterOpen && (
        <div className="mt-2 flex flex-wrap gap-2">
          {(["all", "site", "install", "service"] as const).map((k) => (
            <button key={k} type="button" className={`frs-pill ${kind === k ? "ring-2 ring-[#3D9BEB]" : ""}`} onClick={() => setKind(k)}>
              {k === "all" ? "All" : kindLabel(k)}
            </button>
          ))}
        </div>
      )}
      {(!commission.hide || fixture) && <CommissionStrip title={stripTitle} rollup={rollup} />}
      {mapView && role === "sales" && (
        <div className="frs-card mt-3 p-4" data-testid="sales-map-fallback">
          <b>Visit addresses</b>
          <ul className="mt-2 space-y-1 text-sm">
            {shown.map((v) => {
              const href = mapsLink({ lat: null, lng: null, address: v.address });
              return <li key={v.key}>{v.customerName} · {v.suburb || v.address || "No address"} {href && <a className="text-[#157098] underline" href={href} target="_blank" rel="noreferrer">Navigate</a>}</li>;
            })}
          </ul>
        </div>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-[272px_1fr]">
        <div className="flex flex-col gap-3">
          <div className="frs-card p-3">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-extrabold">{monthLabel}</h3>
              <div className="flex gap-1">
                <button type="button" className="frs-tap rounded-lg bg-[#F1F5FB] px-2 dark:bg-[#122238]" onClick={() => setCursor(addMonthsIso(cursor, -1))} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
                <button type="button" className="frs-tap rounded-lg bg-[#F1F5FB] px-2 dark:bg-[#122238]" onClick={() => setCursor(addMonthsIso(cursor, 1))} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="grid grid-cols-7 text-center text-[11.5px] font-semibold text-slate-500">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="pb-2">{d}</span>)}
            </div>
            <div className="grid grid-cols-7 text-center">
              {monthCells.map((c) => (
                <button key={c.iso} type="button" onClick={() => setCursor(c.iso)} className={`relative flex min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-7 items-center justify-center text-[13px] font-semibold tabular-nums cursor-pointer ${c.inMonth ? "" : "text-slate-300"}`}>
                  {c.iso === today ? <b className="flex h-7 w-7 items-center justify-center rounded-full bg-[#136386] text-white">{Number(c.iso.slice(8))}</b> : Number(c.iso.slice(8))}
                </button>
              ))}
            </div>
          </div>
          <div className="frs-card flex flex-1 flex-col p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-extrabold">Field Reps</h3>
              <span className="rounded-full bg-[#E8F0FE] px-2 py-0.5 text-xs font-semibold text-[#1D4ED8] tabular-nums">{reps.length} active</span>
            </div>
            {reps.map((r) => {
              const count = rawVisits.filter((v) => v.agentId === r.id).length;
              const sel = selectedRepId === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`rep-${r.id}`}
                  onClick={() => setSelectedRepId((cur) => (role === "sales" ? userId : cur === r.id ? null : r.id))}
                  className={`mb-1.5 flex w-full items-center gap-3 rounded-2xl border px-2 py-2 text-left ${sel ? "border-[#136386] bg-[#E8F5FC] dark:border-[#3D9BEB] dark:bg-[#123A66]" : "border-transparent"}`}
                >
                  <InitialsAvatar name={r.name} size={40} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm">{r.name}</b>
                    <span className="block truncate text-xs text-slate-500">{r.title}</span>
                  </span>
                  <span className="text-right text-xs"><b className="block text-sm">{count}</b>visits</span>
                </button>
              );
            })}
            {role !== "sales" && (
              <button type="button" className="mt-auto inline-flex h-[42px] items-center justify-center rounded-full border border-[#B5DDF1] bg-[#F1F9FD] text-sm font-semibold text-[#136386] dark:border-[#1F3550] dark:bg-[#122238] dark:text-[#7FCBF0]" onClick={() => setSelectedRepId(null)}>
                View All Reps →
              </button>
            )}
          </div>
        </div>
        <div className="frs-card relative overflow-visible">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <h2 className="text-xl font-extrabold">{monthLabel}</h2>
            <button type="button" className="rounded-full bg-[#DDF0FA] px-3 py-1 text-xs font-semibold text-[#11658F]" onClick={() => setCursor(today)}>Today</button>
            <button type="button" className="frs-tap" onClick={() => setCursor(addDaysIso(cursor, -7))} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" className="frs-tap" onClick={() => setCursor(addDaysIso(cursor, 7))} aria-label="Next week"><ChevronRight className="h-4 w-4" /></button>
            <div className="ml-auto flex rounded-full bg-[#F1F5FB] p-1 text-xs font-semibold dark:bg-[#122238]">
              {(["all", "site", "install", "service"] as const).map((k) => (
                <button key={k} type="button" className={`rounded-full px-3 py-1.5 ${kind === k ? "bg-white shadow dark:bg-[#0B1626]" : ""}`} onClick={() => setKind(k)}>
                  {k === "all" ? "All" : kindLabel(k)}
                </button>
              ))}
            </div>
          </div>
          {layoutList ? (
            <div className="space-y-2 p-4">
              {shown.map((v) => {
                const duration = scheduleDurationProgress(v.start, v.end);
                const accent = cardAccent({ selected: v.key === selectedKey, inProgress: isInProgress(v.status) });
                return (
                <button key={v.key} type="button" data-accent={accent || undefined} className="fl-data-card flex w-full flex-col gap-2 p-3 text-left" onClick={() => setSelectedKey(v.key)}>
                  <span className="flex w-full items-center justify-between gap-2"><b>{visitTitle(v.kind, v.customerName)}</b><span className="text-xs tabular-nums text-slate-500">{v.date} {v.start}–{v.end}</span></span>
                  <ProportionalDataBar percent={duration.percent} label={duration.label} ariaLabel={duration.ariaLabel} accent={accent} />
                  <span className="text-xs">{v.suburb}</span>
                </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="grid px-2" style={{ gridTemplateColumns: "58px repeat(7,1fr)" }}>
                <div />
                {week.map((d) => {
                  const dt = new Date(`${d}T12:00:00+02:00`);
                  return (
                    <div key={d} className="flex h-10 items-center justify-center text-xs font-bold text-slate-500">
                      {d === today ? <span className="rounded-full bg-[#D6EFFA] px-3 py-1 text-[#11658F]">{dt.toLocaleDateString("en-ZA", { weekday: "short" }).toUpperCase()} {Number(d.slice(8))}</span>
                        : `${dt.toLocaleDateString("en-ZA", { weekday: "short" }).toUpperCase()} ${Number(d.slice(8))}`}
                    </div>
                  );
                })}
              </div>
              <div className="relative mx-2 mb-3 overflow-visible" style={{ height: HOURS.length * HOUR_PX }}>
                <div className="absolute inset-0 grid" style={{ gridTemplateColumns: "58px repeat(7,1fr)" }}>
                  <div />
                  {week.map((d) => <div key={d} className={`border-l border-[#E8EEF7] ${d === today ? "bg-[rgba(61,155,235,.05)]" : ""}`} />)}
                </div>
                {HOURS.map((h, i) => (
                  <div key={h}>
                    <div className="frs-hline" style={{ top: i * HOUR_PX }} />
                    <em className="frs-hourlab" style={{ top: i * HOUR_PX + 3 }}>{hourLabel(h)}</em>
                  </div>
                ))}
                {shown.map((v) => {
                  const dayIdx = week.indexOf(v.date);
                  if (dayIdx < 0) return null;
                  const { top, height } = blockStyle(v.start, v.end, 8, HOUR_PX);
                  const left = `calc(58px + ${dayIdx} * ((100% - 58px) / 7) + 4px)`;
                  const width = `calc((100% - 58px) / 7 - 8px)`;
                  const compact = height <= 58;
                  const duration = scheduleDurationProgress(v.start, v.end);
                  const accent = cardAccent({ selected: selectedKey === v.key, inProgress: isInProgress(v.status) });
                  return (
                    <button
                      key={v.key}
                      type="button"
                      data-testid={`visit-${v.key}`}
                      data-accent={accent || undefined}
                      className={`frs-ev ${v.kind} ${compact ? "compact" : ""} ${selectedKey === v.key ? "sel" : ""}`}
                      style={{ top, height, left, width }}
                      onClick={() => setSelectedKey(v.key)}
                    >
                      <b className="block text-[12.4px] leading-tight">{v.title}</b>
                      <span className="frs-ev-time mt-0.5 block text-[11.4px] tabular-nums">{v.start} – {v.end}</span>
                      {!compact && height > 70 && v.suburb && <span className="mt-0.5 block text-[11.2px]">{v.suburb}</span>}
                      {height > 42 && (
                        <ProportionalDataBar percent={duration.percent} label={duration.label} ariaLabel={duration.ariaLabel} accent={accent} ticks={false} />
                      )}
                    </button>
                  );
                })}
                {nowTop != null && (
                  <>
                    <div className="absolute left-[52px] right-0 z-[6] border-t-2 border-dashed border-[#136386]" style={{ top: nowTop }} />
                    <div className="frs-nowlab" style={{ top: nowTop - 10 }}>{nowLabel(now)}</div>
                  </>
                )}
                {selected && week.includes(selected.date) && (
                  <div className="absolute z-30" style={{ top: 48, right: 16 }}>
                    <VisitEditPopover
                      visit={selected}
                      reps={reps}
                      canAssign={role !== "sales"}
                      onCancel={() => setSelectedKey(null)}
                      onSave={(next) => save(selected, next)}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {!fixture && <CreateLeadDialog open={bookOpen} onOpenChange={setBookOpen} />}
      {fixture && bookOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setBookOpen(false)}>
          <div className="frs-card p-5" onClick={(e) => e.stopPropagation()}>
            <b>Book Site Visit</b>
            <p className="mt-2 text-sm text-muted-foreground">Opens the existing Create lead / site visit booking.</p>
            <button type="button" className="frs-pill mt-3" onClick={() => setBookOpen(false)}>Close</button>
          </div>
        </div>
      )}
      {clash.dialog}
    </div>
  );
}
