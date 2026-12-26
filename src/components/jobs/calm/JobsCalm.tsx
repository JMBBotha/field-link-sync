import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, startOfWeek } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { laneOf } from "@/lib/leadLane";
import { type Person } from "@/lib/jobsBoard";
import { jobToCard, visitToCard, visibleVisitEntries } from "@/lib/cardModel";
import { loadEntries, todayInJohannesburg } from "@/lib/todaysJobs";
import { activeAssignee, type DJob } from "@/lib/dispatchCards";
import { blockKind, jhbMinutes, jhbIso, monthGrid, type ChipKey } from "@/lib/jobsCalm";
import { attachOwnUnassigned, scopeFromRpc } from "@/lib/salesJobVisibility";
import TechLocationBlock from "@/components/jobs/TechLocationBlock";
import AssignTechDialog from "@/components/jobs/AssignTechDialog";
import LeadAssignDialog from "@/components/jobs/LeadAssignDialog";
import ReassignRequestsBanner from "@/components/jobs/ReassignRequestsBanner";
import CreateJobDialog from "@/components/jobs/CreateJobDialog";
import V8PipelineBoard from "@/components/v8/V8PipelineBoard";
import { isAssigned } from "@/lib/assignedLabel";
import { useNewUncontactedLeads } from "@/hooks/useLeadInbox";
import CancelJobDialog from "@/components/jobs/CancelJobDialog";
import { JOB_LIST_QUERY_KEYS, reopenCancelledJob } from "@/lib/cancelJob";
import { buildJobCard } from "@/lib/jobCards";
import { dropIso, jhbTimeOf, type AgendaJob } from "@/lib/weekAgenda";
import WeekAgenda from "./WeekAgenda";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import JobsCalmView, { type CancelledRow, type CalmBlock, type CalmLead, type CalmPerson, type CalmTab, type CalmUnassigned } from "./JobsCalmView";
import ReviewRequestJobActions from "@/components/jobs/ReviewRequestJobActions";

type Job = DJob & { address?: string | null; customer_id?: string | null; created_at?: string | null; review_requested_at?: string | null; customers?: { name?: string | null; first_name?: string | null; email?: string | null; phone?: string | null } | null; customer_locations?: { address?: string | null } | null };
const JOB_COLS = "id, title, status, priority, scheduled_for, started_at, job_type, address, customer_id, created_at, review_requested_at, customers(name, first_name, email, phone), customer_locations!jobs_location_id_fkey(address), assignments(id, profile_id, status, profiles!assignments_profile_id_fkey(full_name, phone, participant_type))";
const CLOSED = ["completed", "cancelled", "canceled"];
const PILL: Record<string, string> = { completed: "Done", in_progress: "On site", dispatched: "En route", scheduled: "Scheduled" };
const plusDay = (d: string, n: number) => todayInJohannesburg(new Date(new Date(`${d}T12:00:00+02:00`).getTime() + n * 86_400_000));
const ageLabel = (iso?: string | null) => { if (!iso) return null; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m >= 1440 ? `${Math.floor(m / 1440)}d` : m >= 60 ? `${Math.floor(m / 60)}h` : `${Math.max(0, m)}m`; };

/** Calm Jobs page (the only Jobs page since 20 Oct). Reuses the Dispatch · Cards queries and the existing assign / create / open flows. */
export default function JobsCalm({ initialTab = "today", salesOnly = false, initialDay, initialAssign }: { initialTab?: CalmTab; salesOnly?: boolean; initialDay?: string; initialAssign?: string | null }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { isOnline } = useOnlineStatus();
  const { toast } = useToast();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<CalmTab>(initialTab);
  const [chip, setChip] = useState<ChipKey | null>(null);
  const [who, setWho] = useState("all");
  const [showAll, setShowAll] = useState(() => sp.get("inbox") === "1");
  const [assignJobId, setAssignJobId] = useState<string | null>(null);
  // Lead Assign opens right here (29 Oct): the old /admin/dispatch?assign hop never mounted the dispatch page.
  const [assignLeadId, setAssignLeadId] = useState<string | null>(initialAssign || null);
  useEffect(() => { if (initialAssign) setAssignLeadId(initialAssign); }, [initialAssign]);
  const [showCreate, setShowCreate] = useState(false);
  // Cancelled filter + Cancel job (Johan 15 Dec 2026).
  const [showCancelled, setShowCancelled] = useState(() => sp.get("cancelled") === "1");
  const [cancelJobId, setCancelJobId] = useState<string | null>(null);
  const [reopenBusy, setReopenBusy] = useState<string | null>(null);
  useEffect(() => {
    if (sp.get("new") !== "1") return;
    setShowCreate(true);
    setSp((p) => {
      const n = new URLSearchParams(p);
      n.delete("new");
      return n;
    }, { replace: true });
  }, [sp, setSp]);
  const today = todayInJohannesburg();
  const [sel, setSel] = useState(initialDay || today);
  const cells = monthGrid(sel);
  const from = tab === "week" ? format(startOfWeek(new Date(`${sel}T12:00:00+02:00`), { weekStartsOn: 1 }), "yyyy-MM-dd") : tab === "month" ? cells[0].day : sel;
  const to = tab === "month" ? plusDay(cells[cells.length - 1].day, 1) : plusDay(from, tab === "week" ? 7 : 1);

  const scopeQ = useQuery({
    queryKey: ["sales-schedule-scope", from, to],
    enabled: salesOnly && tab !== "pipeline",
    queryFn: async () => {
      const { data, error } = await supabase.rpc("sales_schedule_scope", { p_from: from, p_to: to });
      if (error) throw error;
      return scopeFromRpc(data);
    },
  });
  const { data: jobs = [], isLoading: jobsLoading, isError: jobsError, refetch: refetchJobs } = useQuery({
    queryKey: ["jobs-calm", from, to], refetchInterval: 30_000, enabled: tab !== "pipeline",
    queryFn: async () => {
      const { data, error } = await (supabase.from("jobs") as any).select(JOB_COLS)
        .gte("scheduled_for", `${from}T00:00:00+02:00`).lt("scheduled_for", `${to}T00:00:00+02:00`).order("scheduled_for").limit(500);
      if (error) throw error;
      return (data || []) as Job[];
    },
  });
  const { data: openJobs = [] } = useQuery({
    queryKey: ["jobs-calm-unassigned"], refetchInterval: 60_000, enabled: tab !== "pipeline" && !salesOnly,
    queryFn: async () => {
      const { data, error } = await (supabase.from("jobs") as any).select(JOB_COLS)
        .not("status", "in", `(${CLOSED.join(",")})`).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return ((data || []) as Job[]).filter((j) => !activeAssignee(j));
    },
  });
  // Same rows as the red "N new leads" button. Not the old rail, which hid a lead once a salesperson was named.
  const { leads } = useNewUncontactedLeads();
  const { data: booked = { entries: [], names: {} as Record<string, Person> } } = useQuery({
    queryKey: ["jobs-calm-booked", from, to], refetchInterval: 30_000, enabled: tab !== "pipeline",
    queryFn: async () => {
      const entries = await loadEntries({ from, before: to });
      const ids = [...new Set(entries.map((e) => e.agent_id).filter(Boolean))] as string[];
      const names: Record<string, Person> = {};
      if (ids.length) {
        const { data } = await supabase.from("profiles").select("id, full_name, participant_type").in("id", ids);
        (data || []).forEach((p: any) => { names[p.id] = p; });
      }
      return { entries, names };
    },
  });

  useEffect(() => {
    const ch = supabase.channel("jobs-calm-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => { qc.invalidateQueries({ queryKey: ["jobs-calm"] }); qc.invalidateQueries({ queryKey: ["jobs-calm-unassigned"] }); })
      .on("postgres_changes", { event: "*", schema: "public", table: "assignments" }, () => { qc.invalidateQueries({ queryKey: ["jobs-calm"] }); qc.invalidateQueries({ queryKey: ["jobs-calm-unassigned"] }); })
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, () => { qc.invalidateQueries({ queryKey: ["lead-inbox"] }); qc.invalidateQueries({ queryKey: ["jobs-calm-booked"] }); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);
  const refresh = () => ["jobs-calm", "jobs-calm-unassigned", "jobs-calm-booked", "dispatch-cards", "jobs-dispatch", "attention-strip"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const move = useMutation({
    mutationFn: async ({ id, iso }: { id: string; iso: string; prev: string | null }) => {
      const { error } = await supabase.from("jobs").update({ scheduled_for: iso, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      refresh();
      toast({ title: `Moved to ${v.iso.slice(11, 16)}`, description: "Undo from the job if needed." + (v.prev ? ` Was ${v.prev.slice(11, 16)}.` : "") });
    },
    onError: (e: any) => toast({ title: "Couldn't move the job", description: e.message, variant: "destructive" }),
  });

  // Design 01 cards: the same jobs the timeline shows (same sales scope, cancelled left out), no extra query.
  const jobCards = useMemo(() => {
    const scope = salesOnly ? (scopeQ.data ?? { jobIds: new Set<string>(), leadIds: new Set<string>() }) : null;
    const now = new Date();
    return (scope ? jobs.filter((j) => scope.jobIds.has(j.id)) : jobs)
      .filter((j) => !["cancelled", "canceled"].includes(String(j.status || "").toLowerCase()))
      .map((j) => {
        const c = jobToCard(j);
        const names = (j.assignments || []).filter((a) => String(a.status || "").toLowerCase() !== "rejected").map((a) => a.profiles?.full_name || "Assigned");
        return buildJobCard({ id: j.id, title: j.title, job_type: j.job_type, status: j.status, scheduled_for: j.scheduled_for, started_at: j.started_at, place: c.place, clientName: j.customers?.name, assignees: names, late: c.urgency.key === "late" }, now);
      });
  }, [jobs, salesOnly, scopeQ.data]);

  // Design 09: admin week as day agendas, from the week's jobs and the open list already loaded.
  const toAgenda = (j: Job): AgendaJob => ({ id: j.id, title: j.title ?? null, status: j.status ?? null, scheduled_for: j.scheduled_for ?? null, job_type: (j as any).job_type ?? null,
    place: jobToCard(j).place, assignee: (j.assignments || []).find((a) => String(a.status || "").toLowerCase() !== "rejected")?.profiles?.full_name ?? null });

  const model = useMemo(() => {
    const people: Record<string, CalmPerson & { lane: "sales" | "service" }> = {};
    const blocks: CalmBlock[] = [];
    const scope = salesOnly ? (scopeQ.data ?? { jobIds: new Set<string>(), leadIds: new Set<string>() }) : null;
    const visibleJobs = scope ? jobs.filter((j) => scope.jobIds.has(j.id)) : jobs;
    const visibleEntries = scope
      ? booked.entries.filter((e) => (e.job_id ? scope.jobIds.has(e.job_id) : !!e.lead_id && scope.leadIds.has(e.lead_id)))
      : booked.entries;
    visibleJobs.filter((j) => !["cancelled", "canceled"].includes(String(j.status || "").toLowerCase())).forEach((j) => {
      const c = jobToCard(j); const a = activeAssignee(j) as any; const s = String(j.status || "").toLowerCase();
      const pid = a?.profile_id || null;
      if (pid && !people[pid]) people[pid] = { id: pid, name: a?.profiles?.full_name || "Assigned", role: c.lane === "sales" ? "Sales" : "Tech", dot: "grey", lane: c.lane === "sales" ? "sales" : "service" };
      if (pid && s === "in_progress") people[pid].dot = "green";
      else if (pid && s === "dispatched" && people[pid].dot !== "green") people[pid].dot = "orange";
      const late = c.urgency.key === "late";
      blocks.push({ id: j.id, kind: "job", personId: pid, day: j.scheduled_for ? todayInJohannesburg(new Date(j.scheduled_for)) : today, start: jhbMinutes(j.scheduled_for), dur: 120,
        title: `${j.job_type ? `${j.job_type[0].toUpperCase()}${j.job_type.slice(1)}` : ""}${j.job_type && j.title ? " · " : ""}${j.title || ""}` || "Job",
        place: c.place, block: blockKind(c, j.job_type), pill: late ? null : PILL[s] || null, late, draggable: s !== "completed" && !!j.scheduled_for });
    });
    // A visit dated today can belong to a job whose scheduled_for is another day. Sales still see that job.
    if (scope) {
      const seen = new Set(blocks.map((b) => b.id));
      visibleEntries.filter((e) => e.job_id && !seen.has(e.job_id) && !["cancelled", "canceled"].includes(String(e.status || "").toLowerCase())).forEach((e) => {
        const jobId = e.job_id;
        if (!jobId) return;
        const c = visitToCard(e, booked.names); const pid = e.agent_id;
        if (pid && !people[pid]) people[pid] = { id: pid, name: booked.names[pid]?.full_name || "Assigned", role: c.lane === "sales" ? "Sales" : "Tech", dot: "grey", lane: c.lane === "sales" ? "sales" : "service" };
        const start = e.start_time ? Number(e.start_time.slice(0, 2)) * 60 + Number(e.start_time.slice(3, 5)) : null;
        blocks.push({ id: jobId, kind: "job", personId: pid, day: e.date, start, dur: 120, title: c.title, place: c.place, block: blockKind(c), late: c.urgency.key === "late", pill: null });
        seen.add(jobId);
      });
    }
    visibleVisitEntries(visibleEntries).filter((e) => !e.job_id && e.lead_id && !["cancelled", "canceled", "resolved_before_visit"].includes(e.status || "")).forEach((e) => {
      const c = visitToCard(e, booked.names); const pid = e.agent_id;
      if (pid && !people[pid]) people[pid] = { id: pid, name: booked.names[pid]?.full_name || "Assigned", role: c.lane === "sales" ? "Sales" : "Tech", dot: "grey", lane: c.lane === "sales" ? "sales" : "service" };
      const start = e.start_time ? Number(e.start_time.slice(0, 2)) * 60 + Number(e.start_time.slice(3, 5)) : null;
      blocks.push({ id: `v-${e.key}`, kind: "visit", personId: pid, day: e.date, start, dur: 60, title: c.lane === "sales" ? `Sales visit · ${c.title}` : c.title,
        place: c.place, block: blockKind(c), late: c.urgency.key === "late", pill: c.urgency.key === "done" ? "Done" : null });
    });
    Object.values(people).forEach((p) => { if (p.dot === "grey" && blocks.some((b) => b.personId === p.id && b.day === today && b.block !== "done")) p.dot = "blue"; });
    return { people: Object.values(people).sort((a, b) => a.role.localeCompare(b.role) * -1 || a.name.localeCompare(b.name)), blocks };
  }, [jobs, booked, today, salesOnly, scopeQ.data]);

  const { data: cancelledRows = [] } = useQuery({
    queryKey: ["jobs-calm-cancelled"], refetchInterval: 60_000, enabled: tab !== "pipeline" && !salesOnly,
    queryFn: async (): Promise<CancelledRow[]> => {
      const [{ data: cj }, { data: cl }] = await Promise.all([
        (supabase.from("jobs") as any).select("id, title, updated_at, scheduled_for, customers(name)").in("status", ["cancelled", "canceled"]).order("updated_at", { ascending: false }).limit(100),
        // Leads that were cancelled before they became a job (e.g. a service request the client had done elsewhere).
        (supabase.from("leads") as any).select("id, customer_name, service_type, cancellation_reason, scheduled_date, created_at, last_activity_at")
          .eq("status", "cancelled").is("deleted_at", null).is("closed_at", null).order("created_at", { ascending: false }).limit(100),
      ]);
      const jobs = ((cj || []) as any[]);
      const ids = jobs.map((j) => j.id);
      const reasons: Record<string, string> = {};
      if (ids.length) {
        const { data: acts } = await (supabase.from("job_activity_log") as any).select("job_id, details, created_at, action")
          .in("job_id", ids).in("action", ["job_cancelled", "visit_cancelled"]).order("created_at", { ascending: false });
        ((acts || []) as any[]).forEach((a) => { if (!reasons[a.job_id]) reasons[a.job_id] = [a.details?.reason, a.details?.note && !String(a.details.note).startsWith(String(a.details?.reason ?? "\u0000")) ? a.details.note : null].filter(Boolean).join(" · "); });
      }
      const fmt = (d?: string | null) => d ? new Date(d.length === 10 ? d + "T12:00:00+02:00" : d).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" }) : null;
      const leadIdsWithJob = new Set<string>();
      if ((cl || []).length) {
        const { data: lj } = await (supabase.from("jobs") as any).select("lead_id").in("lead_id", ((cl || []) as any[]).map((l) => l.id));
        ((lj || []) as any[]).forEach((x) => x.lead_id && leadIdsWithJob.add(x.lead_id));
      }
      return [
        ...jobs.map((j) => ({ id: j.id, kind: "job" as const, title: j.title || "Job", client: j.customers?.name || null, when: fmt(j.scheduled_for) || ("Cancelled " + fmt(j.updated_at)), reason: reasons[j.id] || null })),
        ...((cl || []) as any[]).filter((l) => !leadIdsWithJob.has(l.id)).map((l) => ({ id: l.id, kind: "lead" as const, title: l.service_type || "Request", client: l.customer_name || null, when: fmt(l.scheduled_date) || ("Added " + fmt(l.created_at)), reason: l.cancellation_reason || null })),
      ];
    },
  });

  const reopenRow = async (r: CancelledRow) => {
    setReopenBusy(r.id);
    try {
      if (r.kind === "job") await reopenCancelledJob(r.id);
      else {
        const { error } = await (supabase.from("leads") as any).update({ status: "pending", lead_status: "new", cancellation_reason: null }).eq("id", r.id).eq("status", "cancelled");
        if (error) throw error;
      }
      toast({ title: "Job reopened", description: (r.client || r.title) + " is back in the active lists." });
      JOB_LIST_QUERY_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e: any) {
      toast({ title: "Couldn't reopen", description: e?.message, variant: "destructive" });
    } finally {
      setReopenBusy(null);
    }
  };

  // New / not contacted, oldest first. A named salesperson with no visit stays here until someone makes contact.
  const rail = leads;
  const toLead = (l: any): CalmLead => ({ id: l.id, name: l.customer_name || "New lead", place: (l.call_area || (l.customer_address || "").split(",")[0] || "").trim() || null,
    phone: l.customer_phone || null, lane: (laneOf(l) || "sales") as "sales" | "service", createdAt: l.created_at, contacted: !!l.first_contact_at });
  const unassigned: CalmUnassigned[] = openJobs.slice(0, 6).map((j) => {
    const c = jobToCard(j);
    return { id: j.id, title: j.customers?.name || j.title || "Job", sub: [c.place, j.title].filter(Boolean).join(" · "), age: ageLabel(j.created_at), lane: c.lane === "sales" ? "sales" : "service" };
  });

  let people = model.people; let blocks = model.blocks;
  // Sales: jobs this person booked or is assigned to, including a technician's installation.
  // Not the office tech board, not the company unassigned queue, no drag. Off does not hide them.
  // Until the scope RPC answers, show nothing rather than every technician's diary.
  if (salesOnly) {
    if (!scopeQ.data) { people = []; blocks = []; }
    else {
      const mine: (typeof people)[number] = { id: "__mine_unassigned", name: "Not assigned yet", role: "Your booking", dot: "grey", lane: "service" };
      const held = attachOwnUnassigned(people, blocks, mine);
      people = held.people; blocks = held.blocks;
    }
  }
  const lateBlocks = blocks.filter((b) => b.late && b.day === today);
  const counts = { leadsNotContacted: rail.filter((l) => !l.first_contact_at).length, late: lateBlocks.length, unassigned: salesOnly ? 0 : openJobs.length };
  const roster = people;
  if (who === "sales") people = people.filter((p) => p.lane === "sales");
  else if (who === "tech") people = people.filter((p) => p.lane !== "sales");
  else if (who !== "all") people = people.filter((p) => p.id === who);
  if (chip === "late") { blocks = lateBlocks; people = people.filter((p) => blocks.some((b) => b.personId === p.id)); }
  if (tab === "today") blocks = blocks.filter((b) => b.day === sel);
  const weekDays = Array.from({ length: 7 }, (_, i) => { const d = plusDay(from, i); return { day: d, label: format(new Date(`${d}T12:00:00+02:00`), "EEE d") }; });
  const leadList = (chip === "leads" ? rail.filter((l) => !l.first_contact_at) : rail).map(toLead);

  return (
    <>
      {!salesOnly && <ReassignRequestsBanner onOpen={setAssignLeadId} />}
      <JobsCalmView tab={tab} onTab={setTab} dateLabel={format(new Date(`${sel}T12:00:00+02:00`), tab === "month" ? "MMMM yyyy" : "EEE d MMM")} onNew={() => setShowCreate(true)}
        leads={showAll || chip === "leads" ? leadList : leadList.slice(0, 3)} leadsTotal={leadList.length} showAllLeads={showAll} onShowAll={() => setShowAll(true)}
        people={people} blocks={blocks} unassigned={salesOnly ? [] : unassigned}
        monthCells={cells} todayDay={today} onPickDay={(d) => { setSel(d); setTab("today"); }} weekDays={weekDays}
        everyone={who} onEveryone={setWho}
        everyoneOptions={[{ value: "all", label: "Everyone ▾" }, { value: "sales", label: "Sales" }, { value: "tech", label: "Technicians" }, ...roster.map((p) => ({ value: p.id, label: p.name }))]}
        emptyJobsLabel={salesOnly ? (scopeQ.isError ? "Couldn't load your jobs" : scopeQ.isLoading ? "Loading your jobs…" : "Nothing booked") : undefined}
        renderJobExtra={salesOnly ? (b) => <TechLocationBlock jobId={b.id} compact /> : undefined}
        chip={chip} onChip={setChip} counts={counts}
        onCallLead={() => {}} onAssignLead={(l) => setAssignLeadId(l.id)} onOpenLead={(l) => navigate(isAssigned(l as any) ? `/admin/bookings/${l.id}` : `/admin/dispatch?lead=${l.id}`)}
        onAssignJob={setAssignJobId} onOpenJob={(id) => navigate(`/admin/jobs/${id}`)}
        onOpenBlock={(b) => b.kind === "job" ? navigate(`/admin/jobs/${b.id}`) : navigate(`/admin/dispatch?lead=${(booked.entries.find((e) => `v-${e.key}` === b.id)?.lead_id) || ""}`)}
        onMoveBlock={salesOnly ? undefined : (b, start) => { if (b.kind !== "job" || !b.draggable) return; const j = jobs.find((x) => x.id === b.id); move.mutate({ id: b.id, iso: jhbIso(b.day, start), prev: j?.scheduled_for || null }); }}
        cancelled={salesOnly ? null : { open: showCancelled, onToggle: () => setShowCancelled((v) => !v), count: cancelledRows.length, rows: cancelledRows, busyId: reopenBusy,
          onOpen: (r) => navigate(r.kind === "job" ? "/admin/jobs/" + r.id : "/admin/bookings/" + r.id), onReopen: (r) => void reopenRow(r) }}
        onCancelJob={salesOnly ? undefined : setCancelJobId}
        jobCards={tab === "today" || tab === "week" ? jobCards : undefined}
        jobCardsState={{ loading: jobsLoading, error: jobsError, offline: !isOnline, onRetry: () => void refetchJobs() }}
        renderCardExtra={salesOnly ? undefined : (c) => {
          const j = jobs.find((x) => x.id === c.id);
          if (!j || String(j.status || "").toLowerCase() !== "completed") return null;
          return <ReviewRequestJobActions job={j} compact />;
        }}
        weekAgenda={tab === "week" && !salesOnly ? (
          <WeekAgenda days={weekDays.map((d) => ({ day: d.day, label: d.label }))} today={today} jobs={jobs.map(toAgenda)} open={openJobs.map(toAgenda)}
            nowLabel={jhbTimeOf(new Date().toISOString())} onOpen={(id) => navigate(`/admin/jobs/${id}`)}
            onMove={(id, day, prev) => move.mutate({ id, iso: dropIso(day, prev), prev })} />
        ) : undefined}
        pipeline={<V8PipelineBoard />} nowMin={sel === today ? jhbMinutes(new Date().toISOString()) : null} />
      <LeadAssignDialog leadId={assignLeadId} onClose={() => setAssignLeadId(null)} />
      <AssignTechDialog jobId={assignJobId} onClose={() => { setAssignJobId(null); refresh(); }} />
      <CreateJobDialog open={showCreate} onOpenChange={setShowCreate} />
      <CancelJobDialog jobId={cancelJobId} open={!!cancelJobId} onOpenChange={(o) => { if (!o) setCancelJobId(null); }} />
    </>
  );
}

