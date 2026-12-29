import { X as XIcon } from "lucide-react";
import { parseLaneParam, filterLeadsByLane } from "@/lib/drilldown";
import { fuzzyFilter } from "@/lib/fuzzySearch";
import { useState, useEffect, useMemo, useCallback, useRef, Fragment } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshOnVisit } from "@/lib/queryDefaults";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useLeadInbox } from "@/hooks/useLeadInbox";
import LeadCloseActions from "@/components/leads/LeadCloseActions";
import ClosedLeadsDialog from "@/components/leads/ClosedLeadsDialog";
import { useLaneStaff } from "@/hooks/useLaneStaff";
import { laneOf, leadLaneFields, LANE_META, UNKNOWN_LANE_META, type LeadLane } from "@/lib/leadLane";
import CreateLeadDialog from "@/components/CreateLeadDialog";
import { usePresence } from "@/hooks/usePresence";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import LeadPageC, { callOutTitle, useCallOutFeeIncl } from "@/components/leads/LeadPageC";
import AssignSalesRepDialog from "@/components/jobs/AssignSalesRepDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  CalendarDays, Clock, MapPin, Search, Users, AlertTriangle, Wifi, WifiOff,
  GripVertical, ChevronRight, ChevronLeft, Loader2, Filter, Zap, Phone, User, FileText, Info
} from "lucide-react";
import { format, addDays, addMonths, startOfWeek, endOfWeek, startOfMonth, endOfMonth, eachDayOfInterval, isToday, isSameDay, parseISO } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import mapboxgl from "mapbox-gl";
import { SOUTH_AFRICA_MAP_LIMITS } from "@/lib/southAfricaMapBounds";
import "mapbox-gl/dist/mapbox-gl.css";
import { getMapboxToken, getMapboxTokenSync } from "@/lib/mapboxToken";
import { fetchQuoteInvoice } from "@/lib/depositInvoice";
import DepositPaymentChip from "@/components/shared/DepositPaymentChip";
import { KpiGridSkeleton, JobCardListSkeleton } from "@/components/ui/skeletons";
import LeadCardV2 from "@/components/leads/LeadCardV2";
import AttentionStrip from "@/components/jobs/AttentionStrip";
import { hhmm, leadMinutes, fromMinutes, toMinutes, DEFAULT_JOB_MINUTES } from "@/lib/schedulingDefaults";
import { overlapMap } from "@/lib/clash";
import { useClashGuard } from "@/components/scheduling/ClashGuard";
import { useDoubleBookings } from "@/hooks/useDoubleBookings";
import { useOwnScope } from "@/hooks/useOwnScope";
import { useRole } from "@/hooks/useRole";
import { useIsMobile } from "@/hooks/use-mobile";
import NeedsSomeoneTray from "@/components/calendar/NeedsSomeoneTray";
import V8WeekBoard, { type V8Sched } from "@/components/v8/V8WeekBoard";
import { clashGroupText, clashHeadline, clashSummaryOf, dayLabel, loadDayStates, planSummary, scheduleJobDays, type BoardDayState, type DaysPlan } from "@/lib/jobDays";
import { useNeedsReschedule } from "@/hooks/useNeedsReschedule";
import { v8WindowFor, type HoursRow, type CompanyHours } from "@/lib/v8Hours";
import { isTestLead } from "@/lib/callSummary";
import { getHideTest } from "@/components/jobs/PipelineBoard";
import DayCards, { BusyBlock } from "@/components/calendar/DayCards";
import { hoursLabel, calendarText, salesCalendarPeople, mergedMinutes, type WorkWindow, type BlockedTime } from "@/components/calendar/calendarModel";
import { TimeInput24 } from "@/components/ui/time-input-24";
import AvailabilityPicker from "@/components/scheduling/AvailabilityPicker";
import { escapeHtml } from "@/lib/safeText";

// ─── Types ───
interface Lead {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  service_type: string;
  status: string;
  priority: string;
  latitude: number;
  longitude: number;
  scheduled_date: string | null;
  scheduled_time: string | null;
  assigned_agent_id: string | null;
  company_id?: string | null;
  email?: string | null;
  assigned_to_name?: string | null;
  estimated_duration_minutes?: number | null;
  primary_intent?: string | null;
  customer_id?: string | null;
  notes: string | null;
  created_at: string | null;
}

interface Agent {
  id: string;
  full_name: string;
  availability_status: string | null;
}

interface AgentLocation {
  agent_id: string;
  latitude: number;
  longitude: number;
  is_available: boolean | null;
  last_updated: string | null;
}

interface Schedule {
  id: string;
  lead_id: string;
  /** Set for installation handoff rows — keeps sales + install schedules distinct. */
  job_id?: string | null;
  /** Null = unassigned Technical pool slot (first-accept). */
  agent_id: string | null;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  notes: string | null;
  leads?: { customer_name: string; service_type: string; status: string; priority: string; customer_address: string; latitude: number; longitude: number } | null;
  jobs?: { status?: string | null } | null;
  /** Another tile of the same person that overlaps this one (calendar badge). */
  clash?: { start: string; end: string; label: string } | null;
}

const isCancelled = (s?: string | null) => ["cancelled", "canceled"].includes(String(s || "").toLowerCase());


// ─── Constants ───
const STATUS_COLORS: Record<string, string> = {
  pending: "hsl(38, 92%, 50%)",
  accepted: "hsl(217, 91%, 60%)",
  in_progress: "hsl(142, 76%, 36%)",
  completed: "hsl(220, 9%, 46%)",
};

const PRIORITY_COLORS: Record<string, string> = {
  urgent: "destructive",
  high: "destructive",
  medium: "default",
  normal: "secondary",
  low: "outline",
};

const HOURS = Array.from({ length: 15 }, (_, i) => i + 6); // 6AM–20PM

// ─── Helpers ───
/** Placeholder strings written by intake bots when no address was captured yet. */
const isPlaceholderAddress = (address?: string | null) =>
  !address || /^address (pending|to be confirmed)/i.test(address.trim());

const displayAddress = (address?: string | null) =>
  isPlaceholderAddress(address) ? "Address pending" : String(address);

const getSuburb = (address: string) => {
  if (isPlaceholderAddress(address)) return "Address pending";
  const parts = address.split(",").map(s => s.trim());
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
};

const timeToMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};

const minutesToPx = (mins: number, pxPerHour: number) => (mins / 60) * pxPerHour;

// ─── Component ───
/** embedded = Dispatch · Calendar inside the Jobs hub: the hub supplies the title and the attention strip. */
const AdminDispatchPage = ({ embedded = false }: { embedded?: boolean } = {}) => {
  const { toast } = useToast();
  const { confirmBooking, dialog: clashDialog } = useClashGuard();
  const { count: allDoubleBookings, rows: doubleBookingRows } = useDoubleBookings();
  // Linked-admin sales login = company scope (shared rule, homeScope.ownScopeOnly).
  const { ownOnly: isSalesRep, loading: salesLoading } = useOwnScope();
  const { userId, isAdmin, isDispatcher } = useRole();
  const mobile = useIsMobile();
  const doubleBookings = salesLoading ? 0 : isSalesRep ? doubleBookingRows.filter(r => r.profile_id === userId).length : allDoubleBookings;
  // v8 Simple (New layout): calendar first: Timeline (a column/row per person with job blocks) unless the user picked Cards.
  // The Classic layout is gone (Johan 14 Dec 2026), so the v8 calendar is always on. A saved "classic" layout choice is ignored.
  const v8 = true;
  // v8 Schedule board (pipeline-style day columns) is the New-layout default; "Timeline" keeps the old per-person views.
  const [v8View, setV8View] = useState<"board" | "classic">(() => localStorage.getItem("fls.calendar.v8view") === "classic" ? "classic" : "board");
  const [v8Staff, setV8StaffRaw] = useState(() => localStorage.getItem("fls.calendar.v8staff") || "all");
  const [v8Role, setV8RoleRaw] = useState<"all" | "sales" | "tech">(() => { const r = localStorage.getItem("fls.calendar.v8role"); return r === "sales" || r === "tech" ? r : "all"; });
  const setV8Staff = (v: string) => { setV8StaffRaw(v); localStorage.setItem("fls.calendar.v8staff", v); };
  const setV8Role = (v: "all" | "sales" | "tech") => { setV8RoleRaw(v); localStorage.setItem("fls.calendar.v8role", v); };
  const [dayStyle, setDayStyle] = useState<"cards" | "timeline">(() => { const v = localStorage.getItem("fls.calendar.dayStyle"); return v === "timeline" || v === null ? "timeline" : "cards"; });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isOnline: isPresenceOnline } = usePresence("dispatch-presence");
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const inboxMode = searchParams.get("inbox") === "1";
  const laneParam = parseLaneParam(searchParams);
  const { leads: inboxLeads } = useLeadInbox();
  const { salesStaff, technicians, laneById } = useLaneStaff();
  const [showCreateLead, setShowCreateLead] = useState(false);

  const [viewMode, setViewMode] = useState<"day" | "week" | "month">(() => (localStorage.getItem("fls.calendar.v8view") !== "classic" ? "week" : "day"));
  const [currentDate, setCurrentDate] = useState(new Date());
  const [searchQuery, setSearchQuery] = useState("");
  const [showUrgentOnly, setShowUrgentOnly] = useState(false);
  const [draggingLead, setDraggingLead] = useState<Lead | null>(null);
  const [showMapPane, setShowMapPane] = useState(false);
  const [selectedJobIds, setSelectedJobIds] = useState<Set<string>>(new Set());
  // Phones (<768px): start with the unassigned panel folded so the timeline is visible, unless opened for the inbox / a lane.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 768 && searchParams.get("inbox") !== "1" && !searchParams.get("lane"),
  );
  const [quickAssignLead, setQuickAssignLead] = useState<Lead | null>(null);
  const [quickAssignAgent, setQuickAssignAgent] = useState("");
  const [quickAssignDate, setQuickAssignDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [quickAssignStart, setQuickAssignStart] = useState("08:00");
  const [quickAssignEnd, setQuickAssignEnd] = useState("10:00");
  const [jobInfoLead, setJobInfoLead] = useState<Lead | null>(null);
  const [assignRepLead, setAssignRepLead] = useState<Lead | null>(null);
  const [jobInfoSchedule, setJobInfoSchedule] = useState<Schedule | null>(null);

  // Sales job → quote. The quote-builder resolver opens the latest
  // non-superseded quote for this lead or creates a draft hung on it.
  const openQuoteForLead = useCallback((lead: Lead) => {
    const params = new URLSearchParams({ leadId: lead.id });
    if (lead.customer_id) params.set("customerId", lead.customer_id);
    navigate(`/admin/quote-builder?${params.toString()}`);
  }, [navigate]);

  // Multi-select & drag-drop state
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [shakeSlot, setShakeSlot] = useState<string | null>(null);

  const PX_PER_HOUR = 80;

  // ─── Data queries ───
  const { data: allLeads = [], isLoading: leadsLoading, isError: leadsError } = useQuery({
    queryKey: ["dispatch-leads", userId, isSalesRep],
    enabled: !!userId && !salesLoading,
    ...refreshOnVisit,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leads")
        .select("*")
        .is("deleted_at", null)
        .in("status", ["pending", "accepted", "in_progress"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Lead[];
    },
    meta: {
      onError: (err: Error) => toast({ title: "Failed to load jobs", description: err.message, variant: "destructive" }),
    },
  });

  // ?lead=<id> opens the existing Job Details sheet for that lead (used by the Jobs board).
  const leadParam = searchParams.get("lead");
  useEffect(() => {
    if (!leadParam || leadsLoading) return;
    let cancelled = false;
    const clear = () => setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("lead"); return n; }, { replace: true });
    const found = allLeads.find((l) => l.id === leadParam);
    if (found) { setJobInfoLead(found); clear(); return; }
    supabase.from("leads").select("*").eq("id", leadParam).maybeSingle().then(({ data }) => {
      if (cancelled) return;
      if (data) setJobInfoLead(data as Lead);
      clear();
    });
    return () => { cancelled = true; };
  }, [leadParam, leadsLoading, allLeads, setSearchParams]);

  // ?assign=<id> opens the Assign dialog for that lead (Jobs board "Assign" button).
  const assignParam = searchParams.get("assign");
  useEffect(() => {
    if (!assignParam || leadsLoading) return;
    let cancelled = false;
    const clear = () => setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("assign"); return n; }, { replace: true });
    const open = (lead: Lead) => {
      setQuickAssignLead(lead); setQuickAssignAgent("");
      setQuickAssignDate(lead.scheduled_date || format(new Date(), "yyyy-MM-dd"));
      setQuickAssignStart(hhmm(lead.scheduled_time || "08:00"));
      setQuickAssignEnd(fromMinutes(toMinutes(lead.scheduled_time || "08:00") + leadMinutes(lead)));
    };
    const found = allLeads.find((l) => l.id === assignParam);
    if (found) { open(found); clear(); return; }
    supabase.from("leads").select("*").eq("id", assignParam).maybeSingle().then(({ data }) => {
      if (cancelled) return;
      if (data) open(data as Lead);
      clear();
    });
    return () => { cancelled = true; };
  }, [assignParam, leadsLoading, allLeads, setSearchParams]);

  // ?date=YYYY-MM-DD or ?date=today (old /admin/schedule links, Mandy) opens that day in Day view.
  const dateParam = searchParams.get("date");
  useEffect(() => {
    if (!dateParam) return;
    const d = dateParam === "today" ? new Date() : /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(`${dateParam}T12:00:00`) : null;
    if (d && !isNaN(d.getTime())) { setCurrentDate(d); setViewMode("day"); }
    setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("date"); return n; }, { replace: true });
  }, [dateParam, setSearchParams]);



  const { data: agents = [] } = useQuery({
    queryKey: ["dispatch-agents"],
    queryFn: async () => {
      const { data: roles } = await supabase
        .from("user_roles")
        .select("user_id")
        .eq("role", "field_agent");
      if (!roles?.length) return [];
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, availability_status")
        .in("id", roles.map((r: any) => r.user_id));
      return (profiles || []) as Agent[];
    },
  });

  /**
   * Calendar staff rows = sales people AND technicians for this company.
   * Sales people are staff on dispatch, not techs-only.
   */
  const dispatchAgents = useMemo<Agent[]>(() => {
    const byId = new Map<string, Agent>();
    [...salesStaff, ...technicians].forEach(s =>
      byId.set(s.id, { id: s.id, full_name: s.full_name, availability_status: s.availability_status }),
    );
    agents.forEach(a => { if (!byId.has(a.id)) byId.set(a.id, a); });
    // v8: test people (e.g. "E2E Test Agent") hidden under the same test-record rule/setting as the pipeline board.
    if (v8 && getHideTest()) Array.from(byId.values()).forEach(a => { if (isTestLead(a.full_name)) byId.delete(a.id); });
    return salesLoading ? [] : salesCalendarPeople(Array.from(byId.values()), isSalesRep, userId).sort((a, b) => {
      const laneA = laneRank(laneById.get(a.id) ?? null);
      const laneB = laneRank(laneById.get(b.id) ?? null);
      if (laneA !== laneB) return laneA - laneB;
      return a.full_name.localeCompare(b.full_name);
    });
  }, [salesStaff, technicians, agents, laneById, isSalesRep, userId, salesLoading, v8]);

  // S4: each person's real working window for the visible day (fallback 9 h if the call fails) + blocked time (RLS-limited).
  const dayKey = format(currentDate, "yyyy-MM-dd");
  const { data: workWindows = {} } = useQuery({
    queryKey: ["staff-work-window", dayKey, dispatchAgents.map(a => a.id).join(",")],
    enabled: dispatchAgents.length > 0,
    queryFn: async () => {
      const out: Record<string, WorkWindow | undefined> = {};
      await Promise.all(dispatchAgents.map(async a => {
        const { data, error } = await supabase.rpc("staff_work_window", { p_profile_id: a.id, p_date: dayKey });
        const row = !error && Array.isArray(data) ? data[0] : null;
        if (row) out[a.id] = { is_working: !!row.is_working, start_time: hhmm(row.start_time), end_time: hhmm(row.end_time), source: row.source };
      }));
      return out;
    },
  });
  // S5: off-blocks come from staff_busy_blocks (reason only for admins / the person; others see Off / Busy).
  const { data: blockedTimes = [] } = useQuery({
    queryKey: ["staff-blocked-time", dayKey],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("staff_busy_blocks", { p_from: dayKey, p_to: dayKey });
      if (error) return [];
      return ((data || []) as any[]).map((r, i): BlockedTime => ({
        id: `${r.profile_id}-${i}`, profile_id: r.profile_id, kind: r.kind,
        starts_at: `${r.block_date}T${hhmm(r.start_time)}:00+02:00`,
        ends_at: `${r.block_date}T${String(r.end_time).startsWith("23:59") ? "23:59:59" : hhmm(r.end_time) + ":00"}+02:00`,
        reason: r.label && !["Off", "Busy", "Blocked"].includes(r.label) ? r.label : null,
      }));
    },
  });

  const { data: agentLocations = [] } = useQuery({
    queryKey: ["dispatch-agent-locations"],
    queryFn: async () => {
      const { data, error } = await supabase.from("agent_locations").select("*");
      if (error) throw error;
      return data as AgentLocation[];
    },
    refetchInterval: 30000,
  });

  
  const { data: rawSchedules = [], refetch: refetchSchedules, isLoading: schedulesLoading } = useQuery({
    queryKey: ["dispatch-schedules", userId, isSalesRep],
    enabled: !!userId && !salesLoading,
    ...refreshOnVisit,
    queryFn: async () => {
      let query = supabase.from("job_schedules")
        .select("*, leads(id, customer_name, service_type, status, priority, customer_address, latitude, longitude), jobs(status)");
      if (isSalesRep) query = query.eq("agent_id", userId || "");
      const { data, error } = await query.order("scheduled_date");
      if (error) throw error;
      return data as Schedule[];
    },
  });

  /**
   * LOCKED RULE: a lead with an assigned person + a scheduled date IS a calendar job,
   * even if no job_schedules row exists yet. Synthesize a schedule-shaped tile for those.
   */
  const schedules = useMemo<Schedule[]>(() => {
    // Lead-level rows suppress the synthesized tile; so does a job-keyed row for the
    // same lead + same person + same date (one tile per visit). A different person
    // or date (sales visit vs later install) keeps its own tile.
    const live = rawSchedules.filter(s => !isCancelled(s.jobs?.status) && !isCancelled(s.leads?.status));
    const withRow = new Set(live.filter(s => !s.job_id).map(s => s.lead_id));
    const jobRowKey = new Set(live.filter(s => s.job_id).map(s => `${s.lead_id}|${s.agent_id}|${s.scheduled_date}`));

    const synthetic: Schedule[] = allLeads
      .filter(l => (!isSalesRep || l.assigned_agent_id === userId) && l.assigned_agent_id && l.scheduled_date && !isCancelled(l.status) && !withRow.has(l.id)
        && !jobRowKey.has(`${l.id}|${l.assigned_agent_id}|${l.scheduled_date}`))
      .map(l => {
        const start = hhmm(l.scheduled_time || "08:00");
        return {
          id: `lead-${l.id}`,
          lead_id: l.id,
          agent_id: l.assigned_agent_id as string,
          scheduled_date: l.scheduled_date as string,
          start_time: start,
          end_time: fromMinutes(toMinutes(start) + leadMinutes(l)),
          notes: null,
          leads: {
            customer_name: l.customer_name,
            service_type: l.service_type,
            status: l.status,
            priority: l.priority,
            customer_address: l.customer_address,
            latitude: l.latitude,
            longitude: l.longitude,
          },
        } as Schedule;
      });
    const all = [...live, ...synthetic];
    const clashes = overlapMap(all.map(s => ({ ...s, label: s.leads?.customer_name || "Booking" })));
    return all.map(s => {
      const o = clashes.get(s.id);
      return o ? { ...s, clash: { start: hhmm(o.start_time), end: hhmm(o.end_time), label: o.leads?.customer_name || "Booking" } } : s;
    });
  }, [rawSchedules, allLeads, isSalesRep, userId]);


  // ─── Realtime subscriptions ───
  useEffect(() => {
    const leadsChannel = supabase
      .channel("dispatch-leads-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dispatch-leads"] });
      })
      .subscribe();

    const schedulesChannel = supabase
      .channel("dispatch-schedules-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "job_schedules" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dispatch-schedules"] });
      })
      .subscribe();

    const locChannel = supabase
      .channel("dispatch-locations-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_locations" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dispatch-agent-locations"] });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(leadsChannel);
      supabase.removeChannel(schedulesChannel);
      supabase.removeChannel(locChannel);
    };
  }, [queryClient]);

  // ─── Derived data ───
  const unassignedLeads = useMemo(() => {
    let leads: Lead[] = inboxMode
      ? (inboxLeads as unknown as Lead[])
      : allLeads.filter(l => !l.assigned_agent_id && l.status === "pending");
    if (isSalesRep) leads = leads.filter(l => laneOf(l) === "sales" && (!l.assigned_agent_id || l.assigned_agent_id === userId));
    if (searchQuery) {
      leads = fuzzyFilter(leads, searchQuery, (l: any) => [
        l.customer_name, l.company_name, l.customer_address, l.normalized_address, l.service_type,
        l.customer_phone, l.phone, l.email,
      ]);
    }
    if (showUrgentOnly) {
      leads = leads.filter(l => l.priority === "urgent" || l.priority === "high");
    }
    if (laneParam) leads = filterLeadsByLane(leads, laneParam);
    return leads;
  }, [allLeads, inboxLeads, inboxMode, searchQuery, showUrgentOnly, laneParam, isSalesRep, userId]);

  const dateRange = useMemo(() => {
    if (viewMode === "day") return [currentDate];
    if (viewMode === "month") return eachDayOfInterval({ start: startOfWeek(startOfMonth(currentDate), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }) });
    const start = startOfWeek(currentDate, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [viewMode, currentDate]);

  // ─── Phase (b): multi-day runs — per-day check-in states and SA holidays / closures for the calendar. ───
  const rangeFrom = format(dateRange[0], "yyyy-MM-dd");
  const rangeTo = format(dateRange[dateRange.length - 1], "yyyy-MM-dd");
  const { data: dayStates } = useQuery({
    queryKey: ["job-day-states", rangeFrom, rangeTo],
    staleTime: 30_000,
    queryFn: async () => {
      try { return new Map((await loadDayStates(rangeFrom, rangeTo) ?? []).map((r: BoardDayState) => [r.schedule_id, r])); }
      catch { return new Map<string, BoardDayState>(); } // before the migration lands
    },
  });
  const { data: holidays } = useQuery({
    queryKey: ["public-holidays", rangeFrom, rangeTo],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("public_holidays").select("holiday_date, name, kind").gte("holiday_date", rangeFrom).lte("holiday_date", rangeTo);
      if (error) return new Map<string, string>();
      const m = new Map<string, string>();
      for (const h of (data ?? []) as { holiday_date: string; name: string; kind: string }[]) {
        // A company closure beats the public name on the same day.
        if (!m.has(h.holiday_date) || h.kind === "closure") m.set(h.holiday_date, h.kind === "closure" ? `${h.name} (closed)` : h.name);
      }
      return m;
    },
  });
  // Dragging a multi-day run moves the whole run: the drop day becomes the first not-yet-worked day.
  const [draggingScheduleRun, setDraggingScheduleRun] = useState(false);
  const [runAsk, setRunAsk] = useState<{ jobId: string; agentId: string; date: string; plan: DaysPlan } | null>(null);
  const [runReason, setRunReason] = useState("");
  const [runBusy, setRunBusy] = useState(false);
  const afterRunMove = (plan: DaysPlan) => {
    toast({ title: "Run moved", description: planSummary(plan) });
    queryClient.invalidateQueries({ queryKey: ["dispatch-schedules"] });
    queryClient.invalidateQueries({ queryKey: ["job-day-states"] });
    queryClient.invalidateQueries({ queryKey: ["jobs"] });
  };
  const moveRun = async (jobId: string, agentId: string, date: string) => {
    try {
      const dry = await scheduleJobDays({ jobId, techId: agentId, startDate: date, dryRun: true });
      if (dry.clash_days > 0) {
        if (isAdmin) { setRunReason(""); setRunAsk({ jobId, agentId, date, plan: dry }); return; }
        toast({ title: "Can't move the run", description: `Busy on ${dry.clash_days} of the ${dry.day_count} days — ask an admin to book anyway.`, variant: "destructive" });
        return;
      }
      const res = await scheduleJobDays({ jobId, techId: agentId, startDate: date });
      if (res.ok === false) { toast({ title: "Not moved", description: res.message, variant: "destructive" }); return; }
      afterRunMove(res);
    } catch (err) {
      toast({ title: "Move failed", description: (err as Error).message, variant: "destructive" });
    }
  };
  const confirmRunAnyway = async () => {
    if (!runAsk || runReason.trim().length < 3) return;
    setRunBusy(true);
    try {
      const res = await scheduleJobDays({ jobId: runAsk.jobId, techId: runAsk.agentId, startDate: runAsk.date, force: true, reason: runReason.trim() });
      if (res.ok === false) toast({ title: "Not moved", description: res.message, variant: "destructive" });
      else { afterRunMove(res); setRunAsk(null); }
    } catch (err) {
      toast({ title: "Move failed", description: (err as Error).message, variant: "destructive" });
    }
    setRunBusy(false);
  };

  const schedulesForDates = useMemo(() => {
    const map = new Map<string, Schedule[]>();
    dateRange.forEach(d => {
      const key = format(d, "yyyy-MM-dd");
      map.set(key, schedules.filter(s => s.scheduled_date === key));
    });
    return map;
  }, [schedules, dateRange]);

  // Stats
  const stats = useMemo(() => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const inProgressToday = allLeads.filter(l => l.status === "in_progress").length;
    const onlineAgents = agentLocations.filter(a => {
      if (!a.last_updated) return false;
      const diff = Date.now() - new Date(a.last_updated).getTime();
      return diff < 10 * 60 * 1000; // 10 mins
    }).length;
    return {
      unassigned: unassignedLeads.length,
      inProgress: inProgressToday,
      onlineAgents,
      totalAgents: dispatchAgents.length,
    };
  }, [unassignedLeads, allLeads, agentLocations, dispatchAgents]);

  // ─── Mutations ───
  const assignMutation = useMutation({
    mutationFn: async ({
      leadId, agentId, date, startTime, endTime, scheduleId, jobId,
    }: {
      leadId: string; agentId: string; date: string; startTime: string; endTime: string;
      /** Existing job_schedules row being moved (real rows only, not synthesized lead tiles). */
      scheduleId?: string | null;
      /** Installation job this slot belongs to — schedules are keyed by job, never by lead alone. */
      jobId?: string | null;
    }) => {
      // Resolve the exact schedule row. A lead can have BOTH a sales visit row and an
      // installation row, so never collapse them with a single maybeSingle() on lead_id.
      let targetId: string | null = scheduleId && !scheduleId.startsWith("lead-") ? scheduleId : null;
      let targetJobId: string | null = jobId ?? null;

      if (!targetId) {
        let q = supabase.from("job_schedules").select("id, job_id").eq("lead_id", leadId);
        q = targetJobId ? q.eq("job_id", targetJobId) : q.is("job_id", null);
        const { data: rows } = await q.order("created_at", { ascending: true }).limit(1);
        const existing = rows?.[0] as { id: string; job_id: string | null } | undefined;
        if (existing) {
          targetId = existing.id;
          targetJobId = targetJobId ?? existing.job_id ?? null;
        }
      } else if (targetJobId === null) {
        const { data: row } = await supabase.from("job_schedules").select("job_id").eq("id", targetId).maybeSingle();
        targetJobId = (row as any)?.job_id ?? null;
      }

      if (targetId) {
        const { error } = await supabase
          .from("job_schedules")
          .update({ agent_id: agentId, scheduled_date: date, start_time: startTime, end_time: endTime })
          .eq("id", targetId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("job_schedules")
          .insert({ lead_id: leadId, job_id: targetJobId, agent_id: agentId, scheduled_date: date, start_time: startTime, end_time: endTime } as any);
        if (error) throw error;
      }

      if (targetJobId) {
        // Installation job: reassign/reschedule the JOB, leave the sales lead's own
        // assignment and lane untouched.
        const { error: jobErr } = await supabase
          .from("jobs")
          .update({ scheduled_for: `${date}T${hhmm(startTime)}:00+02:00` } as any)
          .eq("id", targetJobId);
        if (jobErr) throw jobErr;
        const { data: existingAssignment } = await supabase
          .from("assignments")
          .select("id")
          .eq("job_id", targetJobId)
          .in("assignment_type", ["primary", "internal"])
          .limit(1);
        const { error: asgErr } = existingAssignment?.[0]
          ? await supabase.from("assignments").update({ profile_id: agentId } as any).eq("id", existingAssignment[0].id)
          : await supabase.from("assignments").insert([{ job_id: targetJobId, profile_id: agentId, assignment_type: "internal", status: "accepted" } as any]);
        if (asgErr) throw asgErr;
      } else {
        // Update lead — check the row really changed (RLS can turn an update into a silent no-op)
        const { data: assigned, error: assignErr } = await supabase
          .from("leads")
          .update({
            assigned_agent_id: agentId,
            scheduled_date: date,
            scheduled_time: startTime,
            assignment_method: laneById.get(agentId) === "sales" ? "manual_sales" : "manual_dispatch",
          })
          .eq("id", leadId)
          .select("id");
        if (assignErr) throw assignErr;
        if (!assigned?.length) throw new Error("Not saved: you don't have permission to assign this lead.");
      }
    },

    onSuccess: (_, variables) => {
      const agentName = dispatchAgents.find(a => a.id === variables.agentId)?.full_name || "technician";
      toast({ title: `Job assigned to ${agentName}` });
      queryClient.invalidateQueries({ queryKey: ["dispatch-leads"] });
      queryClient.invalidateQueries({ queryKey: ["dispatch-schedules"] });
    },
    onError: (err: any) => {
      toast({ title: "Assignment failed", description: err.message, variant: "destructive" });
    },
  });

  // Job Details "Calendar slot" follows edits made in the same dialog (DB trigger moves the row; realtime refetches)
  const callOutFee = useCallOutFeeIncl();
  const liveSlot: any = jobInfoLead
    ? (rawSchedules as any[]).find((r) => jobInfoSchedule && r.id === jobInfoSchedule.id)
      ?? (rawSchedules as any[]).find((r) => r.lead_id === jobInfoLead.id && !r.job_id)
      ?? jobInfoSchedule
    : null;

  // ─── Lane (sales vs service) ───
  const setLaneMutation = useMutation({
    mutationFn: async ({ leadId, lane }: { leadId: string; lane: LeadLane | null }) => {
      const { error } = await supabase
        .from("leads")
        .update(leadLaneFields(lane) as any)
        .eq("id", leadId);
      if (error) throw error;
    },
    onSuccess: (_, v) => {
      toast({ title: v.lane ? `Lane set to ${LANE_META[v.lane].label}` : "Lane cleared — needs a human" });
      // Keep the open Quick Assign dialog in sync so the agent/date/time UI appears
      // immediately after the dispatcher picks a lane (no close/reopen needed).
      setQuickAssignLead(prev =>
        prev && prev.id === v.leadId ? ({ ...prev, ...leadLaneFields(v.lane) } as Lead) : prev
      );
      queryClient.invalidateQueries({ queryKey: ["dispatch-leads"] });
      queryClient.invalidateQueries({ queryKey: ["lead-inbox"] });
    },
    onError: (err: any) => toast({ title: "Could not set lane", description: err.message, variant: "destructive" }),
  });

  // ─── Multi-select handler ───
  const handleCardClick = (e: React.MouseEvent, leadId: string) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      setMultiSelectedIds(prev => {
        const next = new Set(prev);
        if (next.has(leadId)) next.delete(leadId);
        else next.add(leadId);
        return next;
      });
    }
  };

  // ─── Drag & Drop handlers ───
  const handleDragStart = (e: React.DragEvent, lead: Lead) => {
    // If multi-selected, drag all selected; otherwise drag just this one
    const dragIds = multiSelectedIds.size > 0 && multiSelectedIds.has(lead.id)
      ? Array.from(multiSelectedIds)
      : [lead.id];
    setDraggingLead(lead);
    setIsDragging(true);
    e.dataTransfer.setData("text/plain", dragIds.join(","));
    e.dataTransfer.effectAllowed = "move";

    // Custom ghost image
    const ghost = document.createElement("div");
    ghost.className = "fixed pointer-events-none bg-blue-900/70 border-2 border-blue-400 rounded-lg shadow-2xl text-white text-xs px-3 py-2 z-50";
    ghost.textContent = dragIds.length > 1 ? `${dragIds.length} jobs` : lead.customer_name;
    ghost.style.cssText = "position:absolute;top:-1000px;left:-1000px;opacity:0.85;";
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 40, 20);
    requestAnimationFrame(() => document.body.removeChild(ghost));
  };

  const handleScheduleDragStart = (e: React.DragEvent, schedule: Schedule) => {
    setDraggingScheduleRun(((schedule as Schedule & { day_count?: number | null }).day_count ?? 0) > 1);
    const lead = allLeads.find(l => l.id === schedule.lead_id);
    if (lead) {
      setDraggingLead(lead);
      setIsDragging(true);
      e.dataTransfer.setData("text/plain", schedule.lead_id);
      e.dataTransfer.setData("application/schedule-id", schedule.id);
      if (schedule.job_id) e.dataTransfer.setData("application/job-id", schedule.job_id);
      // Carry the tile's own time so a move keeps its length (day view) and its start time (week view)
      if (schedule.start_time) e.dataTransfer.setData("application/start-time", schedule.start_time);
      if (schedule.end_time) e.dataTransfer.setData("application/end-time", schedule.end_time);
      e.dataTransfer.effectAllowed = "move";

    }
  };

  const handleDrop = async (e: React.DragEvent, agentId: string, dateStr: string, dropHour: number, keepStart = false) => {
    e.preventDefault();
    setDragOverSlot(null);
    setIsDragging(false);
    const rawIds = e.dataTransfer.getData("text/plain");
    if (!rawIds) return;

    const leadIds = rawIds.split(",").filter(Boolean);
    // Moving an existing tile targets THAT schedule row (and its install job), never lead_id alone.
    const draggedScheduleId = e.dataTransfer.getData("application/schedule-id") || null;
    const draggedJobId = e.dataTransfer.getData("application/job-id") || null;
    const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
    const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const runRow = draggedScheduleId ? (schedules.find((x) => x.id === draggedScheduleId) as (Schedule & { day_count?: number | null }) | undefined) : undefined;
    if (draggedJobId && (runRow?.day_count ?? 0) > 1) {
      setMultiSelectedIds(new Set()); setDraggingLead(null);
      await moveRun(draggedJobId, agentId, dateStr);
      return;
    }
    const dragStart = e.dataTransfer.getData("application/start-time");
    const dragEnd = e.dataTransfer.getData("application/end-time");
    const dragDur = dragStart && dragEnd && toMin(dragEnd) > toMin(dragStart) ? toMin(dragEnd) - toMin(dragStart) : 0;
    const startMin = keepStart && dragStart ? toMin(dragStart) : dropHour * 60;
    const hour = Math.floor(startMin / 60);
    const startTime = toHHMM(startMin);
    // New booking from the tray: the lead's own length, else 3 h (1 h sales). Never wraps past midnight.
    const firstLead = allLeads.find((l) => l.id === leadIds[0]);
    const newDur = firstLead ? leadMinutes(firstLead as any) : DEFAULT_JOB_MINUTES;
    const endTime = toHHMM(Math.min(startMin + (dragDur || newDur), 23 * 60 + 59));

    // Clash check over the full duration, excluding the dragged booking itself
    const slotKey = `${agentId}-${dateStr}-${hour}`;
    for (const lid of leadIds) {
      const ok = await confirmBooking({
        profileId: agentId, date: dateStr, start: startTime, end: endTime,
        excludeJobId: draggedJobId, excludeLeadId: draggedJobId ? null : lid,
        entity: draggedJobId ? { type: "job", id: draggedJobId } : { type: "lead", id: lid },
      });
      if (!ok) {
        setShakeSlot(slotKey);
        setTimeout(() => setShakeSlot(null), 600);
        setDraggingLead(null);
        return;
      }
    }

    // Assign all dragged leads
    const agentName = dispatchAgents.find(a => a.id === agentId)?.full_name || "technician";
    if (leadIds.length > 1) {
      // Bulk assign - show consolidated toast after all mutations
      let completed = 0;
      leadIds.forEach(leadId => {
        assignMutation.mutate(
          { leadId, agentId, date: dateStr, startTime, endTime },
          {
            onSuccess: () => {
              completed++;
              if (completed === leadIds.length) {
                toast({ title: `${leadIds.length} jobs assigned to ${agentName} — ${startTime}–${endTime}` });
              }
            },
          }
        );
      });
    } else {
      leadIds.forEach(leadId => {
        assignMutation.mutate({
          leadId, agentId, date: dateStr, startTime, endTime,
          scheduleId: draggedScheduleId, jobId: draggedJobId,
        });
      });
    }


    setMultiSelectedIds(new Set());
    setDraggingLead(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleSlotDragEnter = (slotKey: string) => {
    setDragOverSlot(slotKey);
  };

  const handleSlotDragLeave = () => {
    setDragOverSlot(null);
  };

  const handleDragEnd = () => {
    setDraggingScheduleRun(false);
    setIsDragging(false);
    setDragOverSlot(null);
    setDraggingLead(null);
  };

  // ─── v8 board drops: only the existing handlers (handleDrop = reschedule/assign; job info dialog / job page for unschedule + cancel). ───
  const v8Board = v8 && v8View === "board";
  useEffect(() => { if (!v8Board && viewMode === "month") setViewMode("week"); }, [v8Board, viewMode]);
  const v8Dragged = (e: React.DragEvent) => {
    const sid = e.dataTransfer.getData("application/schedule-id") || null;
    const sch = sid ? schedules.find(x => x.id === sid) : undefined;
    const leadId = (e.dataTransfer.getData("text/plain") || "").split(",")[0];
    return { sch, lead: allLeads.find(l => l.id === (sch?.lead_id || leadId)) || draggingLead };
  };
  const v8DropDay = (e: React.DragEvent, dateStr: string) => {
    const { sch, lead } = v8Dragged(e);
    const agent = sch?.agent_id || (v8Staff !== "all" ? v8Staff : null);
    if (agent) { void handleDrop(e, agent, dateStr, 8, !!sch); return; }
    e.preventDefault(); handleDragEnd();
    if (sch?.job_id && !sch.agent_id) { navigate(`/admin/jobs/${sch.job_id}`); return; }
    if (lead) { setQuickAssignLead(lead); setQuickAssignAgent(""); setQuickAssignDate(dateStr); setQuickAssignStart(hhmm(lead.scheduled_time || "08:00")); setQuickAssignEnd(fromMinutes(toMinutes(lead.scheduled_time || "08:00") + leadMinutes(lead))); }
  };
  const [v8Ask, setV8Ask] = useState<{ kind: "unschedule" | "resched" | "cancel"; leadId: string; jobId: string | null; scheduleId: string | null; name: string } | null>(null);
  const [v8Reason, setV8Reason] = useState("");
  const [v8Busy, setV8Busy] = useState(false);
  const [v8ShowCancelled, setV8ShowCancelled] = useState(false);
  const [v8ShowResched, setV8ShowResched] = useState(false);
  const { data: v8Resched = [] } = useNeedsReschedule(v8);
  const v8Refresh = () => ["dispatch-schedules", "dispatch-leads", "v8-cancelled", "needs-reschedule", "dispatch-cards", "jobs-dispatch"].forEach(k => queryClient.invalidateQueries({ queryKey: [k] }));
  const v8DropZone = (e: React.DragEvent, zone: "unscheduled" | "sunday" | "resched" | "cancel") => {
    if (zone === "sunday") { const sun = dateRange.find(d => d.getDay() === 0) || addDays(startOfWeek(currentDate, { weekStartsOn: 1 }), 6); v8DropDay(e, format(sun, "yyyy-MM-dd")); return; }
    const { sch, lead } = v8Dragged(e);
    e.preventDefault(); handleDragEnd();
    const leadId = sch?.lead_id || lead?.id;
    if (!leadId) return;
    if (zone === "unscheduled" && !sch && lead && !lead.assigned_agent_id && !lead.scheduled_date) { toast({ title: "Already unscheduled" }); return; }
    setV8Reason("");
    setV8Ask({ kind: zone === "cancel" ? "cancel" : zone === "resched" ? "resched" : "unschedule", leadId, jobId: sch?.job_id || null, scheduleId: sch && !sch.id.startsWith("lead-") ? sch.id : null, name: sch?.leads?.customer_name || lead?.customer_name || "this booking" });
  };
  const v8Run = async () => {
    if (!v8Ask) return;
    setV8Busy(true);
    const a = v8Ask;
    const { error } = a.kind === "cancel"
      ? await (supabase.rpc as any)("fl_cancel_booking", { p_lead_id: a.leadId, p_reason: v8Reason.trim(), p_job_id: a.jobId, p_schedule_id: a.scheduleId })
      : await (supabase.rpc as any)("fl_unschedule_booking", { p_lead_id: a.leadId, p_job_id: a.jobId, p_schedule_id: a.scheduleId, p_reason: a.kind === "resched" ? v8Reason.trim() : null });
    setV8Busy(false);
    if (error) { toast({ title: a.kind === "cancel" ? "Could not cancel" : "Could not unschedule", description: error.message, variant: "destructive" }); return; }
    setV8Ask(null); v8Refresh();
    toast({ title: a.kind === "cancel" ? `Cancelled · ${a.name}` : a.kind === "resched" ? `Needs rescheduling · ${a.name}` : `Unscheduled · ${a.name}`, description: a.kind === "cancel" ? "Kept under Cancelled; reopen it any time. The assigned person was notified in the app (no client message)." : "Back in Unscheduled. The assigned person was notified in the app." });
  };
  const { data: v8Hours = { rows: [] as HoursRow[], company: null as CompanyHours } } = useQuery({
    queryKey: ["v8-staff-hours", dispatchAgents.map(a => a.id).join(",")],
    enabled: v8 && dispatchAgents.length > 0,
    staleTime: 300_000,
    queryFn: async () => {
      const ids = dispatchAgents.map(a => a.id);
      const [h, p] = await Promise.all([
        supabase.from("staff_work_hours").select("profile_id, day_of_week, start_time, end_time, is_working").in("profile_id", ids),
        supabase.from("profiles").select("company_id").eq("id", userId || "").maybeSingle(),
      ]);
      const cid = (p.data as any)?.company_id;
      const c = cid ? await (supabase.from("companies") as any).select("work_days, work_start, work_end").eq("id", cid).maybeSingle() : { data: null };
      return { rows: (h.data || []) as HoursRow[], company: (c.data || null) as CompanyHours };
    },
  });
  const { data: v8Cancelled = [] } = useQuery({
    queryKey: ["v8-cancelled"],
    enabled: v8,
    queryFn: async () => {
      const [l, j, r] = await Promise.all([
        (supabase.from("leads") as any).select("id, customer_name, service_type, scheduled_date, scheduled_time, assigned_agent_id, created_at").eq("status", "cancelled").is("deleted_at", null).order("created_at", { ascending: false }).limit(40),
        (supabase.from("jobs") as any).select("id, lead_id, title, scheduled_for").eq("status", "cancelled").not("lead_id", "is", null).order("updated_at", { ascending: false }).limit(40),
        (supabase.from("status_change_log") as any).select("entity_id, new_status, created_at").eq("field_name", "cancel_reason").order("created_at", { ascending: false }).limit(200),
      ]);
      const why = new Map<string, string>();
      ((r.data || []) as any[]).forEach(x => { if (!why.has(x.entity_id)) why.set(x.entity_id, x.new_status); });
      const jobs = ((j.data || []) as any[]).map(x => ({ key: `j${x.id}`, leadId: x.lead_id as string, jobId: x.id as string, name: x.title as string, when: x.scheduled_for ? format(new Date(x.scheduled_for), "d MMM HH:mm") : "", reason: why.get(x.id) || "" }));
      const jobLeads = new Set(jobs.map(x => x.leadId));
      const leads = ((l.data || []) as any[]).filter(x => !jobLeads.has(x.id)).map(x => ({ key: `l${x.id}`, leadId: x.id as string, jobId: null as string | null, name: x.customer_name as string, when: x.scheduled_date ? `${x.scheduled_date} ${hhmm(x.scheduled_time || "")}` : "", reason: why.get(x.id) || "" }));
      return [...jobs, ...leads];
    },
  });
  const v8Reopen = async (c: { leadId: string; jobId: string | null; name: string }) => {
    const { error } = await (supabase.rpc as any)("fl_reopen_booking", { p_lead_id: c.leadId, p_job_id: c.jobId });
    if (error) { toast({ title: "Could not reopen", description: error.message, variant: "destructive" }); return; }
    v8Refresh();
    toast({ title: `Reopened · ${c.name}`, description: c.jobId ? "Back on its old slot: drag it to a new day or person." : "Back in Unscheduled: drag it onto a day or use Assign." });
  };

  // ─── Map ───
  useEffect(() => {
    if (!showMapPane || !mapContainerRef.current) return;
    let cancelled = false;
    (async () => {
      const token = getMapboxTokenSync() || (await getMapboxToken());
      if (cancelled || !token || !mapContainerRef.current) return;

      mapboxgl.accessToken = token;
      const map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: "mapbox://styles/mapbox/dark-v11",
        center: [18.4241, -33.9249], // Cape Town
        zoom: 11,
        ...SOUTH_AFRICA_MAP_LIMITS,
      });
      mapRef.current = map;
      map.on("load", () => updateMapMarkers());
    })();

    return () => {
      cancelled = true;
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [showMapPane]);

  useEffect(() => {
    if (mapRef.current && showMapPane) updateMapMarkers();
  }, [selectedJobIds, agentLocations, showMapPane, allLeads]);

  const updateMapMarkers = () => {
    markersRef.current.forEach(m => m.remove());
    markersRef.current = [];

    const jobsToShow = selectedJobIds.size > 0
      ? allLeads.filter(l => selectedJobIds.has(l.id))
      : allLeads.filter(l => l.status !== "completed").slice(0, 20);

    jobsToShow.forEach(lead => {
      const el = document.createElement("div");
      el.style.cssText = `width:12px;height:12px;border-radius:50%;background:${STATUS_COLORS[lead.status] || "#6b7280"};border:2px solid white;cursor:pointer;`;
      const marker = new mapboxgl.Marker(el)
        .setLngLat([lead.longitude, lead.latitude])
        .setPopup(new mapboxgl.Popup({ offset: 10 }).setHTML(
          `<div style="font-size:12px;"><strong>${escapeHtml(lead.customer_name)}</strong><br/>${escapeHtml(lead.service_type)}<br/><span style="color:#888">${escapeHtml(getSuburb(lead.customer_address))}</span></div>`
        ))
        .addTo(mapRef.current!);
      markersRef.current.push(marker);
    });

    // Agent locations
    agentLocations.forEach(loc => {
      const agent = dispatchAgents.find(a => a.id === loc.agent_id);
      const el = document.createElement("div");
      el.style.cssText = `width:16px;height:16px;border-radius:50%;background:hsl(204,100%,36%);border:2px solid white;cursor:pointer;`;
      el.title = agent?.full_name || "Agent";
      const marker = new mapboxgl.Marker(el)
        .setLngLat([loc.longitude, loc.latitude])
        .setPopup(new mapboxgl.Popup({ offset: 10 }).setHTML(
          `<div style="font-size:12px;"><strong>${escapeHtml(agent?.full_name || "Agent")}</strong><br/><span style="color:#888">Last seen: ${loc.last_updated ? format(new Date(loc.last_updated), "HH:mm") : "N/A"}</span></div>`
        ))
        .addTo(mapRef.current!);
      markersRef.current.push(marker);
    });
  };

  // ─── Navigation ───
  const goToday = () => setCurrentDate(new Date());
  const goPrev = () => setCurrentDate(d => viewMode === "month" ? addMonths(d, -1) : addDays(d, viewMode === "day" ? -1 : -7));
  const goNext = () => setCurrentDate(d => viewMode === "month" ? addMonths(d, 1) : addDays(d, viewMode === "day" ? 1 : 7));

  // ─── Keyboard shortcuts ───
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Ignore when typing in inputs
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.key === "Escape") {
          (e.target as HTMLElement).blur();
          setMultiSelectedIds(new Set());
        }
        return;
      }
      if (e.key === "a" || e.key === "A") {
        e.preventDefault();
        setSidebarCollapsed(false);
        setTimeout(() => searchInputRef.current?.focus(), 100);
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        setViewMode(prev => prev === "day" ? "week" : "day");
      } else if (e.key === "Escape") {
        setMultiSelectedIds(new Set());
        setDraggingLead(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // ─── Agent online status helper ───
  const isAgentOnline = (agentId: string) => {
    if (isPresenceOnline(agentId)) return true;
    const loc = agentLocations.find(a => a.agent_id === agentId);
    if (!loc?.last_updated) return false;
    return Date.now() - new Date(loc.last_updated).getTime() < 10 * 60 * 1000;
  };

  // ─── Conflict check ───
  const hasConflict = (agentId: string, dateStr: string, hour: number) => {
    const daySchedules = schedulesForDates.get(dateStr) || [];
    const agentScheds = daySchedules.filter(s => s.agent_id === agentId);
    const slotStart = hour * 60;
    const slotEnd = (hour + 1) * 60;
    return agentScheds.some(s => {
      const sStart = timeToMinutes(s.start_time);
      const sEnd = timeToMinutes(s.end_time);
      return slotStart < sEnd && slotEnd > sStart;
    });
  };

  const isInitialLoading = leadsLoading && schedulesLoading;

  if (isInitialLoading) {
    return (
      <div className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto">
        <KpiGridSkeleton count={4} />
        <div className="grid gap-4 md:grid-cols-2">
          <JobCardListSkeleton rows={3} />
          <JobCardListSkeleton rows={3} />
        </div>
      </div>
    );
  }

  if (leadsError) {
    return (
      <div className="flex items-center justify-center h-full p-12">
        <div className="text-center space-y-3">
          <AlertTriangle className="h-10 w-10 text-destructive mx-auto" />
          <p className="font-medium">Failed to load jobs</p>
          <p className="text-sm text-muted-foreground">Check your connection and try again.</p>
          <Button variant="outline" onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </div>
    );
  }

  return (
    <div data-no-bounce className="flex flex-col h-full overflow-hidden">
      {/* ─── Header Stats Bar ─── */}
      <div className="shrink-0 border-b bg-card p-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-4 mr-auto">
          {!embedded && (
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-bold">Dispatch calendar</h2>
            </div>
          )}
          {doubleBookings > 0 && (
            <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive" data-testid="double-bookings-chip">
              <AlertTriangle className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />{doubleBookings} double booking{doubleBookings === 1 ? "" : "s"}
            </span>
          )}
          {v8 ? (
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground" data-testid="v8-live-chip">
              <Zap className="h-3 w-3 text-emerald-600" />{stats.inProgress} in progress · <Users className="h-3 w-3" />{stats.onlineAgents}/{stats.totalAgents} online
            </span>
          ) : <div className="hidden md:flex items-center gap-3">
            <StatBadge icon={<Zap className="h-3.5 w-3.5" />} label="In Progress" value={stats.inProgress} variant="success" />
            <StatBadge icon={<Users className="h-3.5 w-3.5" />} label="Online" value={`${stats.onlineAgents}/${stats.totalAgents}`} variant="primary" />
          </div>}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={goPrev}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={goToday}>Today</Button>
          <Button variant="outline" size="sm" onClick={goNext}><ChevronRight className="h-4 w-4" /></Button>
          <span className="text-sm font-medium min-w-[120px] text-center">
            {viewMode === "month" ? format(currentDate, "MMMM yyyy") : viewMode === "day"
              ? format(currentDate, "EEE, d MMM yyyy")
              : `${format(dateRange[0], "d MMM")} – ${format(dateRange[dateRange.length - 1], "d MMM yyyy")}`}
          </span>
          <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as "day" | "week" | "month")}>
            <TabsList className="h-8">
              <TabsTrigger value="day" className="text-xs px-3 h-7">Day</TabsTrigger>
              <TabsTrigger value="week" className="text-xs px-3 h-7">Week</TabsTrigger>
              {v8Board && <TabsTrigger value="month" className="text-xs px-3 h-7">Month</TabsTrigger>}
            </TabsList>
          </Tabs>
          {v8 && <Tabs value={v8View} onValueChange={v => { const n = v === "classic" ? "classic" : "board"; setV8View(n); localStorage.setItem("fls.calendar.v8view", n); if (n === "classic" && viewMode === "month") setViewMode("week"); }}><TabsList className="h-8" data-testid="v8-cal-style"><TabsTrigger value="board" className="text-xs">Board</TabsTrigger><TabsTrigger value="classic" className="text-xs">Timeline</TabsTrigger></TabsList></Tabs>}
          {!v8Board && !mobile && !isSalesRep && (isAdmin || isDispatcher) && viewMode === "day" && <Tabs value={dayStyle} onValueChange={v => { const next = v === "timeline" ? "timeline" : "cards"; setDayStyle(next); localStorage.setItem("fls.calendar.dayStyle", next); }}><TabsList className="h-8"><TabsTrigger value="cards" className="text-xs">Cards</TabsTrigger><TabsTrigger value="timeline" className="text-xs">Timeline</TabsTrigger></TabsList></Tabs>}
          <Button
            variant={showMapPane ? "default" : "outline"}
            size="sm"
            onClick={() => setShowMapPane(!showMapPane)}
          >
            <MapPin className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {!embedded && <AttentionStrip className="mx-3 mt-2 shrink-0" />}
      {/* ─── Main content: sidebar + timeline (+ optional map) ─── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Unassigned Jobs Sidebar */}
        <div className={`shrink-0 border-r bg-card flex flex-col transition-all duration-200 ${sidebarCollapsed ? "w-10" : v8 ? "w-full sm:w-60" : "w-full sm:w-80"}`}>
          {sidebarCollapsed ? (
            <div className="flex h-full flex-col items-center pt-2">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Show panel"
                aria-label="Show panel"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-2 ring-primary/30 transition hover:scale-110 hover:bg-primary/85 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
              >
                <ChevronRight className="h-5 w-5" strokeWidth={3} />
              </button>
            </div>
          ) : (
            <>
              <div className="p-3 border-b space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">{inboxMode ? "New Leads Inbox" : "Unassigned Jobs"}</h3>
                  <div className="flex items-center gap-1">
                    <Badge variant={inboxMode ? "destructive" : "secondary"} className="text-xs">{unassignedLeads.length}</Badge>
                    <button onClick={() => setSidebarCollapsed(true)} className="p-1 hover:bg-muted rounded" title="Collapse"><ChevronLeft className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                {laneParam && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" className="h-7 rounded-full gap-1 text-xs" aria-label={`Clear ${LANE_META[laneParam].label} filter`}
                      onClick={() => setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("lane"); return n; })}>
                      {LANE_META[laneParam].label} <XIcon className="h-3 w-3" />
                    </Button>
                  </div>
                )}
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    ref={searchInputRef}
                    placeholder="Search jobs... (A)"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 h-8 text-xs"
                  />
                </div>
                <div className="flex gap-1.5">
                  <Button
                    variant={showUrgentOnly ? "default" : "outline"}
                    size="sm"
                    className="flex-1 text-xs h-7"
                    onClick={() => setShowUrgentOnly(!showUrgentOnly)}
                  >
                    <Filter className="h-3 w-3 mr-1" />
                    {showUrgentOnly ? "Urgent/High" : "Urgent"}
                  </Button>
                  <Button
                    variant={inboxMode ? "default" : "outline"}
                    size="sm"
                    className="flex-1 text-xs h-7"
                    onClick={() => {
                      const next = new URLSearchParams(searchParams);
                      if (inboxMode) next.delete("inbox");
                      else next.set("inbox", "1");
                      setSearchParams(next, { replace: true });
                    }}
                  >
                    {inboxMode ? "Show all" : "Inbox only"}
                  </Button>
                  {inboxMode && <ClosedLeadsDialog className="flex-1 text-xs h-7" />}
                </div>
                <Button
                  variant="brand"
                  size="sm"
                  className="w-full text-xs h-7"
                  onClick={() => setShowCreateLead(true)}
                >
                  New Lead
                </Button>
              </div>
              <ScrollArea className="flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block [&>[data-radix-scroll-area-viewport]>div]:!min-w-0">
                <div className="p-2 space-y-1.5">
                  {unassignedLeads.length === 0 && (
                    <div className="px-3 py-8 text-center space-y-1">
                      <p className="text-xs font-medium">
                        {inboxMode ? "Inbox clear" : "No unassigned jobs"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {inboxMode
                          ? "Every lead has a salesperson or technician and a date."
                          : "Nothing waiting to be dispatched."}
                      </p>
                    </div>
                  )}
                  {unassignedLeads.map(lead => (
                    <motion.div
                      key={lead.id}
                      layout
                      whileDrag={{ scale: 1.05, rotate: 2, zIndex: 50 }}
                      whileHover={{ scale: 1.02 }}
                      draggable
                      onDragStartCapture={(e) => handleDragStart(e as any, lead)}
                      onDragEndCapture={handleDragEnd}
                      onClick={(e) => handleCardClick(e as any, lead.id)}
                      className={`rounded-lg cursor-grab active:cursor-grabbing transition-colors group ${
                        multiSelectedIds.has(lead.id)
                          ? "ring-2 ring-primary"
                          : ""
                      }`}
                    >
                      <LeadCardV2
                        lead={lead as any}
                        className="border-0 border-l-4 bg-transparent p-0 shadow-none"
                        onOpen={() => { setJobInfoLead(lead); setJobInfoSchedule(null); }}
                        onAssign={() => {
                          setQuickAssignLead(lead);
                          setQuickAssignAgent("");
                          setQuickAssignDate(format(currentDate, "yyyy-MM-dd"));
                          setQuickAssignStart("08:00");
                          setQuickAssignEnd("10:00");
                        }}
                        extra={
                          <div className="flex w-full flex-wrap items-center gap-1" onClick={e => e.stopPropagation()}>
                            {(["sales", "service"] as LeadLane[]).map(l => (
                              <Button key={l} type="button" size="sm" variant={laneOf(lead) === l ? "default" : "outline"} className="h-6 px-2 text-xs"
                                disabled={setLaneMutation.isPending} onClick={() => setLaneMutation.mutate({ leadId: lead.id, lane: l })}>
                                {LANE_META[l].label}
                              </Button>
                            ))}
                            {lead.scheduled_time && (
                              <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                                <Clock className="h-2.5 w-2.5" />{lead.scheduled_time.slice(0, 5)}
                              </span>
                            )}
                            {lead.priority && (
                              <Badge variant={PRIORITY_COLORS[lead.priority] as any || "secondary"} className="ml-auto h-5 shrink-0 text-xs">
                                {lead.priority}
                              </Badge>
                            )}
                            {inboxMode && <div className="w-full pt-1"><LeadCloseActions lead={lead} compact /></div>}
                          </div>
                        }
                      />
                    </motion.div>
                  ))}
                </div>
              </ScrollArea>
            </>
          )}
        </div>

        {/* Timeline + Map area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Map Pane */}
          {showMapPane && (
            <div className="h-48 border-b shrink-0 relative">
              <div ref={mapContainerRef} className="w-full h-full" />
            </div>
          )}

          {/* Resource Timeline */}
          <div className="flex-1 overflow-auto">
            {v8Board ? (
              <V8WeekBoard days={dateRange} month={viewMode === "month"} byDate={schedulesForDates as unknown as Map<string, V8Sched[]>}
                people={dispatchAgents} staff={v8Staff} setStaff={setV8Staff}
                role={v8Role} setRole={setV8Role} salesIds={new Set(salesStaff.map(x => x.id))} techIds={new Set([...technicians.map(x => x.id), ...agents.map(x => x.id)])}
                laneOf={sch => { const l = allLeads.find(x => x.id === sch.lead_id); return l ? laneOf(l) : null; }}
                winFor={(id, d) => v8WindowFor(id, d, v8Hours.rows, v8Hours.company)}
                cancelled={v8Cancelled.length} onCancelledTray={() => setV8ShowCancelled(true)} resched={v8Resched.length} onReschedTray={() => setV8ShowResched(true)}
                dragOver={dragOverSlot} setDragOver={setDragOverSlot}
                onCardDragStart={(e, sch) => handleScheduleDragStart(e, sch as Schedule)} onDragEnd={handleDragEnd}
                onOpen={sch => { const l = allLeads.find(x => x.id === sch.lead_id); if (l) { setJobInfoLead(l); setJobInfoSchedule(sch as Schedule); } else if (sch.job_id) navigate(`/admin/jobs/${sch.job_id}`); }}
                onDropDay={v8DropDay} onDropZone={v8DropZone}
                dayStates={dayStates} holidays={holidays} draggingRun={draggingScheduleRun}
                unscheduled={unassignedLeads.length} onTray={() => setSidebarCollapsed(c => !c)}
                sundayLabel={(() => { const sun = dateRange.find(d => d.getDay() === 0); return viewMode === "month" || !sun ? "Sunday · on-call only" : `Sun ${format(sun, "d")} · on-call only (drop to book)`; })()} />
            ) : (<>
            {(() => { const nsLeads = allLeads.filter(l => !l.assigned_agent_id && !!l.scheduled_time && dateRange.some(d => format(d, "yyyy-MM-dd") === l.scheduled_date) && !isCancelled(l.status) && (!isSalesRep || laneOf(l) === "sales"));
              const nsPool = isSalesRep ? [] : Array.from(schedulesForDates.values()).flat().filter(isPoolSchedule);
              // v8: the "Needs someone" tray only shows when something actually needs a person.
              return v8 && nsLeads.length === 0 && nsPool.length === 0 ? null : (
            <NeedsSomeoneTray
              leads={allLeads.filter(l => !l.assigned_agent_id && !!l.scheduled_time && dateRange.some(d => format(d, "yyyy-MM-dd") === l.scheduled_date) && !isCancelled(l.status) && (!isSalesRep || laneOf(l) === "sales"))}
              pool={isSalesRep ? [] : Array.from(schedulesForDates.values()).flat().filter(isPoolSchedule)}
              onLeadDragStart={handleDragStart} onScheduleDragStart={handleScheduleDragStart} onDragEnd={handleDragEnd}
              onAssignLead={lead => { setQuickAssignLead(lead); setQuickAssignAgent(""); setQuickAssignDate(lead.scheduled_date || format(currentDate, "yyyy-MM-dd")); setQuickAssignStart(hhmm(lead.scheduled_time || "08:00")); setQuickAssignEnd(fromMinutes(toMinutes(lead.scheduled_time || "08:00") + leadMinutes(lead))); }}
              onAssignPool={s => { if (s.job_id) navigate(`/admin/jobs/${s.job_id}`); }} />); })()}
            {viewMode === "day" && (mobile || dayStyle === "cards" || isSalesRep) ? (
              <DayCards date={format(currentDate, "yyyy-MM-dd")} groups={groupAgentsByLane(dispatchAgents, laneById)}
                schedules={schedulesForDates.get(format(currentDate, "yyyy-MM-dd")) || []} leads={allLeads} sales={isSalesRep}
                isAgentOnline={isAgentOnline} onJobInfoClick={(lead, schedule) => { setJobInfoLead(lead); setJobInfoSchedule(schedule); }}
                onScheduleDragStart={handleScheduleDragStart} onDragEnd={handleDragEnd} onDrop={handleDrop} onDragOver={handleDragOver}
                dragOverSlot={dragOverSlot} onSlotDragEnter={handleSlotDragEnter} onSlotDragLeave={handleSlotDragLeave}
                windows={workWindows} blocked={blockedTimes} showReason={id => isAdmin || isDispatcher || id === userId} />
            ) : viewMode === "day" ? (
              <DayTimeline
                date={currentDate}
                agents={dispatchAgents}
                laneById={laneById}
                schedules={schedulesForDates.get(format(currentDate, "yyyy-MM-dd")) || []}
                isAgentOnline={isAgentOnline}
                hasConflict={hasConflict}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onScheduleDragStart={handleScheduleDragStart}
                pxPerHour={PX_PER_HOUR}
                allLeads={allLeads}
                onJobInfoClick={(lead, schedule) => { setJobInfoLead(lead); setJobInfoSchedule(schedule); }}
                onQuoteClick={openQuoteForLead}
                isDragging={isDragging}
                dragOverSlot={dragOverSlot}
                onSlotDragEnter={handleSlotDragEnter}
                onSlotDragLeave={handleSlotDragLeave}
                shakeSlot={shakeSlot}
              />
            ) : (
              <WeekTimeline
                sales={isSalesRep}
                dates={dateRange}
                agents={dispatchAgents}
                laneById={laneById}
                schedulesMap={schedulesForDates}
                isAgentOnline={isAgentOnline}
                hasConflict={hasConflict}
                onDrop={(e, a, d, h) => handleDrop(e, a, d, h, true)}
                onDragOver={handleDragOver}
                onScheduleDragStart={handleScheduleDragStart}
                pxPerHour={PX_PER_HOUR}
                allLeads={allLeads}
                onJobInfoClick={(lead, schedule) => { setJobInfoLead(lead); setJobInfoSchedule(schedule); }}
                onQuoteClick={openQuoteForLead}
                isDragging={isDragging}
                dragOverSlot={dragOverSlot}
                onSlotDragEnter={handleSlotDragEnter}
                onSlotDragLeave={handleSlotDragLeave}
              />
            )}
            </>)}
          </div>
        </div>
      </div>

      {clashDialog}
      <Dialog open={!!runAsk} onOpenChange={o => { if (!o) setRunAsk(null); }}>
        <DialogContent className="max-w-md" data-testid="run-book-anyway">
          <DialogHeader>
            <DialogTitle>Book the run anyway?</DialogTitle>
            <DialogDescription>{runAsk ? `${planSummary(runAsk.plan)}. ${(() => { const c = clashSummaryOf(runAsk.plan); return c ? clashHeadline(c, runAsk.plan.day_count) : `Busy on ${runAsk.plan.clash_days} of the ${runAsk.plan.day_count} days`; })()}.` : ""}</DialogDescription>
          </DialogHeader>
          {runAsk && (() => {
            // Long runs can clash on dozens of days: group by booking, then the first 8 days and "+ N more".
            const hit = runAsk.plan.days.filter((d) => (d.clashes?.length ?? 0) > 0);
            const sum = clashSummaryOf(runAsk.plan);
            return (
              <div className="max-h-[50vh] space-y-2 overflow-y-auto" data-testid="run-clash-summary">
                {sum && hit.length > 3 && (
                  <ul className="space-y-0.5 text-sm" data-testid="run-clash-groups">
                    {sum.by_label.map((g) => <li key={g.label} className="break-words font-medium">{clashGroupText(g)}</li>)}
                    {sum.more_labels > 0 && <li className="text-muted-foreground">+ {sum.more_labels} more bookings</li>}
                  </ul>
                )}
                <ul className="space-y-1 text-sm">
                  {hit.slice(0, 8).map((d) => (
                    <li key={d.date} className="break-words rounded-md bg-red-50 px-2 py-1 text-red-900 dark:bg-red-950/40 dark:text-red-200">
                      Day {d.day_index} · {dayLabel(d.date)}: {d.clashes!.map((c) => `${c.start}–${c.end} ${c.label}`).join(", ")}
                    </li>))}
                </ul>
                {hit.length > 8 && <p className="text-xs text-muted-foreground" data-testid="run-clash-more">+ {hit.length - 8} more clash days, up to {dayLabel(hit[hit.length - 1].date)}</p>}
              </div>
            );
          })()}
          <Textarea value={runReason} onChange={(e) => setRunReason(e.target.value)} placeholder="Why book over the clash?" data-testid="run-book-anyway-reason" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRunAsk(null)}>Cancel</Button>
            <Button variant="destructive" disabled={runBusy || runReason.trim().length < 3} onClick={() => void confirmRunAnyway()} data-testid="run-book-anyway-confirm">Book anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!v8Ask} onOpenChange={o => { if (!o) setV8Ask(null); }}>
        <DialogContent className="sm:max-w-sm" data-testid="v8-zone-dialog">
          <DialogHeader><DialogTitle>{v8Ask?.kind === "cancel" ? `Cancel ${v8Ask?.name}? (client called it off)` : v8Ask?.kind === "resched" ? `${v8Ask?.name} needs rescheduling` : `Unschedule ${v8Ask?.name}?`}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{v8Ask?.kind === "cancel"
            ? "Only when the client called it off. It's marked cancelled and leaves every live list, calendar, alert and job list. It's never deleted: an admin can reopen it from Cancelled. The assigned person gets an in-app notice; no message goes to the client."
            : v8Ask?.kind === "resched" ? "It stays active, comes off the calendar and the person, and waits in Needs rescheduling (and the attention alerts) until it's booked again. The assigned person gets an in-app notice."
            : "Clears the date, time and person, and puts it back in Unscheduled. The assigned person gets an in-app notice."}</p>
          {v8Ask?.kind !== "unschedule" && <Textarea rows={2} value={v8Reason} onChange={e => setV8Reason(e.target.value)} placeholder="Reason (required)" />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setV8Ask(null)}>Back</Button>
            <Button variant={v8Ask?.kind === "cancel" ? "destructive" : "default"} disabled={v8Busy || (v8Ask?.kind !== "unschedule" && v8Reason.trim().length < 3)} onClick={() => void v8Run()}>
              {v8Ask?.kind === "cancel" ? "Yes, cancel it" : v8Ask?.kind === "resched" ? "Move to Needs rescheduling" : "Unschedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={v8ShowResched} onOpenChange={setV8ShowResched}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto" data-testid="v8-resched-tray">
          <DialogHeader><DialogTitle>Needs rescheduling · {v8Resched.length}</DialogTitle></DialogHeader>
          {v8Resched.length === 0 && <p className="text-sm text-muted-foreground">Nothing waiting.</p>}
          {v8Resched.map(c => (
            <div key={c.key} className="flex items-center gap-2 border-t py-2 text-sm first:border-t-0">
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{c.name}</div><div className="truncate text-xs text-muted-foreground">Reason: {c.reason} · since {format(new Date(c.since), "d MMM HH:mm")}</div></div>
              <Button size="sm" variant="outline" onClick={() => {
                setV8ShowResched(false);
                if (c.jobId) { navigate(`/admin/jobs/${c.jobId}`); return; }
                const l = allLeads.find(x => x.id === c.leadId);
                if (l) { setQuickAssignLead(l); setQuickAssignAgent(""); setQuickAssignDate(format(currentDate, "yyyy-MM-dd")); setQuickAssignStart("08:00"); setQuickAssignEnd(fromMinutes(toMinutes("08:00") + leadMinutes(l))); }
              }}>Rebook</Button>
            </div>))}
        </DialogContent>
      </Dialog>
      <Dialog open={v8ShowCancelled} onOpenChange={setV8ShowCancelled}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Cancelled · {v8Cancelled.length}</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">History only: these are out of every live list. Reopen puts one back to an active status (logged).</p>
          {v8Cancelled.length === 0 && <p className="text-sm text-muted-foreground">Nothing cancelled.</p>}
          {v8Cancelled.map(c => (
            <div key={c.key} className="flex items-center gap-2 border-t py-2 text-sm first:border-t-0">
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{c.name}</div><div className="truncate text-xs text-muted-foreground">{[c.when, c.reason && `Reason: ${c.reason}`].filter(Boolean).join(" · ")}</div></div>
              {(isAdmin || isDispatcher) && <Button size="sm" variant="outline" onClick={() => void v8Reopen(c)}>Reopen</Button>}
            </div>))}
        </DialogContent>
      </Dialog>
      {/* ─── Quick Assign Dialog ─── */}
      <Dialog open={!!quickAssignLead} onOpenChange={(open) => { if (!open) setQuickAssignLead(null); }}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Assign Lead</DialogTitle>
            <DialogDescription>
              Assign <span className="font-semibold">{quickAssignLead?.customer_name}</span> – {quickAssignLead?.service_type}
            </DialogDescription>
          </DialogHeader>
          {(() => {
            const lane = quickAssignLead ? laneOf(quickAssignLead) : null;
            if (!lane) {
              return (
                <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
                  <p className="font-medium">This lead needs a human to pick a lane.</p>
                  <p className="text-xs text-muted-foreground">
                    Sales leads go to a named salesperson. Service leads are offered to nearby technicians.
                    Nothing is broadcast until you choose.
                  </p>
                  <div className="flex gap-2">
                    {(["sales", "service"] as LeadLane[]).map(l => (
                      <Button
                        key={l}
                        size="sm"
                        variant="outline"
                        disabled={setLaneMutation.isPending}
                        onClick={() => quickAssignLead && setLaneMutation.mutate({ leadId: quickAssignLead.id, lane: l })}
                      >
                        {LANE_META[l].label}
                      </Button>
                    ))}
                  </div>
                </div>
              );
            }
            const candidates =
              lane === "sales"
                ? salesStaff.map(s => ({ id: s.id, full_name: s.full_name, st: s.availability_status }))
                : technicians.length
                  ? technicians.map(s => ({ id: s.id, full_name: s.full_name, st: s.availability_status }))
                  : dispatchAgents.map(a => ({ id: a.id, full_name: a.full_name, st: a.availability_status }));
            return (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-sm">{lane === "sales" ? "Salesperson" : "Technician"}</Label>
              <Select value={quickAssignAgent} onValueChange={setQuickAssignAgent}>
                <SelectTrigger>
                  <SelectValue placeholder={candidates.length ? `Select ${lane === "sales" ? "salesperson" : "technician"}` : `No ${lane === "sales" ? "sales" : "technician"} lane people yet`} />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map(a => (
                    <SelectItem key={a.id} value={a.id}>
                      <div className="flex items-center gap-2">
                        <div className={`h-2 w-2 rounded-full ${isAgentOnline(a.id) ? "bg-success" : "bg-muted-foreground/40"}`} />
                        {a.full_name}
                        <span className="text-caption text-muted-foreground">{a.st === "available" ? "Available" : a.st === "busy" ? "Busy" : "Off"}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {lane === "sales"
                  ? "Named assignment — sales leads are never a first-accept race."
                  : "Technician lane only. First-accept broadcast still applies to nearby techs."}
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-sm">Date</Label>
              <Input type="date" value={quickAssignDate} onChange={e => setQuickAssignDate(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-sm">Start Time</Label>
                <TimeInput24 value={quickAssignStart} onChange={e => setQuickAssignStart(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label className="text-sm">End Time</Label>
                <TimeInput24 value={quickAssignEnd} onChange={e => setQuickAssignEnd(e.target.value)} />
              </div>
            </div>
            {lane && quickAssignLead && (
              <AvailabilityPicker lane={lane === "sales" ? "sales" : "service"} date={quickAssignDate} startTime={quickAssignStart}
                minutes={Math.max(15, toMinutes(quickAssignEnd) - toMinutes(quickAssignStart)) || leadMinutes(quickAssignLead)}
                lat={(quickAssignLead as any).latitude ?? null} lng={(quickAssignLead as any).longitude ?? null}
                excludeLeadId={quickAssignLead.id} selectedId={quickAssignAgent}
                onSelect={(id, d, t) => {
                  setQuickAssignAgent(id);
                  if (d) setQuickAssignDate(d);
                  if (t) { const len = Math.max(15, toMinutes(quickAssignEnd) - toMinutes(quickAssignStart)); setQuickAssignStart(t); setQuickAssignEnd(fromMinutes(toMinutes(t) + len)); }
                }} />
            )}
          </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setQuickAssignLead(null)}>Cancel</Button>
            <Button
              disabled={!quickAssignAgent || !laneOf(quickAssignLead || {}) || assignMutation.isPending}

              onClick={async () => {
                if (!quickAssignLead || !quickAssignAgent) return;
                const ok = await confirmBooking({
                  profileId: quickAssignAgent, date: quickAssignDate, start: quickAssignStart, end: quickAssignEnd,
                  excludeLeadId: quickAssignLead.id, entity: { type: "lead", id: quickAssignLead.id },
                });
                if (!ok) return;
                assignMutation.mutate(
                  { leadId: quickAssignLead.id, agentId: quickAssignAgent, date: quickAssignDate, startTime: quickAssignStart, endTime: quickAssignEnd },
                  { onSuccess: () => setQuickAssignLead(null) }
                );
              }}
            >
              {assignMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Assign Job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Job Info Dialog ─── */}
      <Dialog open={!!jobInfoLead} onOpenChange={(open) => { if (!open) { setJobInfoLead(null); setJobInfoSchedule(null); } }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto bg-muted/40 p-3 sm:p-5">
          <DialogHeader className="sr-only">
            <DialogTitle>Lead details</DialogTitle>
            <DialogDescription>Client, call summary, next step, details and history.</DialogDescription>
          </DialogHeader>
          {jobInfoLead && (() => {
            const lead = jobInfoLead;
            const fromList = allLeads.find((l) => l.id === lead.id);
            const live = {
              ...(fromList ?? lead),
              ...(lead.assigned_to_name ? { assigned_agent_id: lead.assigned_agent_id, assigned_to_name: lead.assigned_to_name } : {}),
            };
            const lane = laneOf(lead);
            const unassigned = !live.assigned_agent_id;
            const close = () => { setJobInfoLead(null); setJobInfoSchedule(null); };
            const assign = () => {
              close();
              setQuickAssignLead(lead);
              setQuickAssignAgent("");
              setQuickAssignDate(format(currentDate, "yyyy-MM-dd"));
              setQuickAssignStart("08:00");
              setQuickAssignEnd("10:00");
            };
            const quote = { label: "Create / Open Quote", onClick: () => { close(); openQuoteForLead(lead); } };
            const office = (isAdmin || isDispatcher) && !isSalesRep;
            const repAction = office && lane === "sales" ? {
              label: unassigned ? "Assign rep" : "Reassign rep",
              testId: unassigned ? "assign-rep" : "reassign-rep",
              phone: true,
              className: "bg-[#C2410C] text-white hover:bg-[#9A3412]",
              onClick: () => setAssignRepLead(live),
            } : null;
            const next = lane === "sales"
              ? unassigned
                ? { title: "Book the free quote visit", primary: { label: "Book free quote visit", onClick: assign, testId: "lead-c-assign" }, secondary: [repAction, quote].filter(Boolean) as { label: string; onClick: () => void; testId?: string; phone?: boolean; className?: string }[] }
                : { title: "Prepare and send the quote", primary: quote, secondary: repAction ? [repAction] : undefined }
              : unassigned
                ? { title: callOutTitle(callOutFee), primary: { label: "Book call-out", onClick: assign, testId: "lead-c-assign" } }
                : { title: ["Call-out booked", dispatchAgents.find((a) => a.id === live.assigned_agent_id)?.full_name, liveSlot ? `${liveSlot.scheduled_date} ${hhmm(liveSlot.start_time)}` : live.scheduled_date].filter(Boolean).join(" · ") };
            return (
              <LeadPageC
                lead={live}
                next={next}
                editFields={["customer_name", "customer_phone", "customer_address", "service_type", "priority", "status", "assigned_agent_id", "scheduled_date", "scheduled_time", "order_status", "parts_status", "notes"]}
                onClose={close}
              >
                <div className="space-y-2">
                    {liveSlot && (
                      <p className="text-xs text-muted-foreground">
                        Calendar slot: {liveSlot.scheduled_date} · {hhmm(liveSlot.start_time)} – {hhmm(liveSlot.end_time)}
                      </p>
                    )}
                  <InstallDepositChip leadId={lead.id} showOpen />
                </div>
              </LeadPageC>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setJobInfoLead(null); setJobInfoSchedule(null); }}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AssignSalesRepDialog
        lead={assignRepLead}
        onClose={() => setAssignRepLead(null)}
        onAssigned={(rep) => {
          setJobInfoLead((prev) => prev && assignRepLead && prev.id === assignRepLead.id
            ? { ...prev, assigned_agent_id: rep.id, assigned_to_name: rep.name }
            : prev);
        }}
      />

      <CreateLeadDialog open={showCreateLead} onOpenChange={setShowCreateLead} />
    </div>
  );
};

// ─── Stat Badge ───
const StatBadge = ({ icon, label, value, variant }: { icon: React.ReactNode; label: string; value: number | string; variant: "warning" | "success" | "primary" }) => {
  const colors = {
    warning: "bg-warning/10 text-warning border-warning/20",
    success: "bg-success/10 text-success border-success/20",
    primary: "bg-primary/10 text-primary border-primary/20",
  };
  return (
    <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium ${colors[variant]}`}>
      {icon}
      <span className="font-bold">{value}</span>
      <span className="hidden lg:inline opacity-70">{label}</span>
    </div>
  );
};

// ─── Day Timeline ───
// ─── Lane grouping: Sales first, then Technical, then unlaned ───
const LANE_GROUPS: { key: LeadLane | null; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "service", label: "Technical" },
  { key: null, label: "Needs lane" },
];

/** Sort rank: sales (0), service (1), unknown (2). */
const laneRank = (lane: LeadLane | null | undefined) =>
  lane === "sales" ? 0 : lane === "service" ? 1 : 2;

function groupAgentsByLane(agents: Agent[], laneById: Map<string, LeadLane | null>) {
  return LANE_GROUPS
    .map(g => ({ ...g, agents: agents.filter(a => (laneById.get(a.id) ?? null) === g.key) }))
    .filter(g => g.agents.length > 0);
}

/** Small lane badge for staff rows. Staff badge says "Tech" (not "Service"); lead labels unchanged. */
function LaneBadge({ lane }: { lane: LeadLane | null }) {
  return (
    <span
      className={`shrink-0 rounded border px-1 py-px text-xs font-semibold leading-tight whitespace-nowrap ${
        lane ? LANE_META[lane].className : UNKNOWN_LANE_META.className
      }`}
    >
      {lane?.toUpperCase() || "LANE?"}
    </span>
  );
}

// ─── Install-job deposit chip ───
// Renders the shared deposit chip for a lead's linked installation job
// (jobs.job_type = 'installation' → quote → deposit invoice). No new payment model.
const InstallDepositChip = ({ leadId, compact, showOpen }: { leadId: string; compact?: boolean; showOpen?: boolean }) => {
  const navigate = useNavigate();
  const { data: invoice } = useQuery({
    queryKey: ["install-deposit-invoice", leadId],
    enabled: !!leadId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: job } = await supabase
        .from("jobs")
        .select("quote_id")
        .eq("lead_id", leadId)
        .eq("job_type", "installation")
        .limit(1)
        .maybeSingle();
      if (!(job as any)?.quote_id) return null;
      return fetchQuoteInvoice((job as any).quote_id);
    },
  });
  if (!invoice?.id) return null;
  return (
    <span className="inline-flex items-center gap-1">
      <DepositPaymentChip invoice={invoice} hideAmount accepted className={compact ? "text-xs px-1 py-0" : undefined} />
      {showOpen && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={(e) => { e.stopPropagation(); navigate(`/admin/invoices/${invoice.id}`); }}
        >
          <FileText className="h-3 w-3 mr-1" /> Open invoice
        </Button>
      )}
    </span>
  );
};

/** True when a calendar slot is the installation handoff (created by Pass to Technical). */
const isInstallSchedule = (s: Schedule) => !!s.job_id || (!!s.notes && s.notes.startsWith("Installation"));

/**
 * Technical pool slot: an installation scheduled for a day with NO named technician.
 * This is a calendar slot label only — there is no "Unassigned" person/profile.
 */
const isPoolSchedule = (s: Schedule) => !s.agent_id && !!s.job_id;

// ─── Day Timeline ───
const DayTimeline = ({
  date, agents, schedules, isAgentOnline, hasConflict, onDrop, onDragOver, onScheduleDragStart, pxPerHour, allLeads, onJobInfoClick, onQuoteClick, laneById,
  isDragging, dragOverSlot, onSlotDragEnter, onSlotDragLeave, shakeSlot,
}: {
  date: Date;
  agents: Agent[];
  laneById: Map<string, LeadLane | null>;
  schedules: Schedule[];
  isAgentOnline: (id: string) => boolean;
  hasConflict: (agentId: string, dateStr: string, hour: number) => boolean;
  onDrop: (e: React.DragEvent, agentId: string, dateStr: string, hour: number) => void;
  onDragOver: (e: React.DragEvent) => void;
  onScheduleDragStart: (e: React.DragEvent, schedule: Schedule) => void;
  pxPerHour: number;
  allLeads: Lead[];
  onJobInfoClick: (lead: Lead, schedule: Schedule) => void;
  onQuoteClick?: (lead: Lead) => void;
  isDragging: boolean;
  dragOverSlot: string | null;
  onSlotDragEnter: (slotKey: string) => void;
  onSlotDragLeave: () => void;
  shakeSlot: string | null;
}) => {
  const navigate = useNavigate();
  const dateStr = format(date, "yyyy-MM-dd");
  const now = new Date();
  const currentMinuteOffset = isToday(date) ? (now.getHours() - 6) * pxPerHour + (now.getMinutes() / 60) * pxPerHour : -1;
  const laneGroups = groupAgentsByLane(agents, laneById);

  return (
    <div className="flex min-w-0">
      {/* Time gutter */}
      <div className="shrink-0 w-14 border-r bg-muted/30">
        <div className="h-10 border-b" /> {/* header spacer */}
        {HOURS.map(h => (
          <div key={h} className="border-b flex items-start justify-end pr-2 pt-1 text-xs text-muted-foreground" style={{ height: pxPerHour }}>
            {`${String(h).padStart(2, "0")}:00`}
          </div>
        ))}
      </div>

      {/* Agent columns */}
      <div className="flex flex-1 min-w-0 overflow-x-auto">
        {agents.length === 0 && (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm py-20">
            No staff found. Add sales people or technicians in Settings.
          </div>
        )}

        {laneGroups.map(group => (

          <Fragment key={group.key ?? "unknown"}>
            {/* Lane group header strip */}
            <div className="shrink-0 w-5 border-r bg-muted/20">
              <div className="h-10 border-b flex items-center justify-center overflow-hidden">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground [writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
                  {group.label}
                </span>
              </div>
              {HOURS.map(h => (
                <div key={h} className="border-b" style={{ height: pxPerHour }} />
              ))}
            </div>
            {group.agents.map(agent => {
          const agentSchedules = schedules.filter(s => s.agent_id === agent.id);
          const online = isAgentOnline(agent.id);
          const lane = laneById.get(agent.id) ?? null;

          return (
            <div key={agent.id} className="flex-1 min-w-[160px] border-r last:border-r-0">
              {/* Agent header */}
              <div className="h-10 border-b px-2 flex items-center gap-1.5 bg-muted/30 sticky top-0 z-10">
                <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${online ? "bg-success animate-pulse" : "bg-muted-foreground/40"}`} />
                <span className="text-xs font-medium truncate">{agent.full_name}</span>
                <LaneBadge lane={lane} />
                {online && <span className="text-xs text-success font-semibold ml-auto shrink-0">Online</span>}
              </div>

              {/* Time slots */}
              <div className="relative">
                {HOURS.map(h => {
                  const slotKey = `${agent.id}-${dateStr}-${h}`;
                  const conflict = hasConflict(agent.id, dateStr, h);
                  const isDropTarget = dragOverSlot === slotKey;
                  const isShaking = shakeSlot === slotKey;
                  return (
                    <div
                      key={h}
                      className={`border-b transition-all duration-150 ${
                        isShaking
                          ? "bg-destructive/20 animate-[shake_0.5s_ease-in-out]"
                          : isDropTarget && isDragging
                            ? "bg-blue-600/30 border-2 border-dashed border-blue-400"
                            : conflict
                              ? "bg-destructive/5"
                              : isDragging
                                ? "hover:bg-primary/10"
                                : "hover:bg-primary/5"
                      }`}
                      style={{ height: pxPerHour }}
                      onDragOver={onDragOver}
                      onDragEnter={() => onSlotDragEnter(slotKey)}
                      onDragLeave={onSlotDragLeave}
                      onDrop={(e) => onDrop(e, agent.id, dateStr, h)}
                    />
                  );
                })}

                {/* Scheduled events */}
                {agentSchedules.map(schedule => {
                  const startMins = timeToMinutes(schedule.start_time) - 6 * 60;
                  const endMins = timeToMinutes(schedule.end_time) - 6 * 60;
                  const top = minutesToPx(startMins, pxPerHour);
                  const height = Math.max(minutesToPx(endMins - startMins, pxPerHour), 24);
                  const status = schedule.leads?.status || "pending";

                  return (
                    <motion.div
                      key={schedule.id}
                      layout
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2 }}
                      draggable
                      onDragStartCapture={(e) => onScheduleDragStart(e as any, schedule)}
                      className="absolute left-1 right-1 rounded-md px-1.5 py-1 text-xs cursor-pointer overflow-y-auto border shadow-sm"
                      style={{
                        top,
                        height,
                        background: `linear-gradient(135deg, ${STATUS_COLORS[status] || "#6b7280"}, ${STATUS_COLORS[status] || "#6b7280"}cc)`,
                        borderColor: STATUS_COLORS[status] || "#6b7280",
                        color: "white",
                      }}
                      title={schedule.clash ? `Overlaps ${schedule.clash.start}–${schedule.clash.end} with ${schedule.clash.label}` : `${calendarText(schedule.leads?.customer_name, calendarText(schedule.leads?.service_type))} • ${hhmm(schedule.start_time)}–${hhmm(schedule.end_time)}`}
                      onClick={() => {
                        const lead = allLeads.find(l => l.id === schedule.lead_id);
                        if (lead) { onJobInfoClick(lead, schedule); }
                      }}
                    >
                      {(() => {
                        const qLead = allLeads.find(l => l.id === schedule.lead_id);
                        return qLead && laneOf(qLead) === "sales" && onQuoteClick ? (
                          <button
                            type="button"
                            title="Create / open quote"
                            className="absolute top-1 right-1 rounded bg-white/20 hover:bg-white/40 p-0.5"
                            onClick={(e) => { e.stopPropagation(); onQuoteClick(qLead); }}
                          >
                            <FileText className="h-3 w-3" />
                          </button>
                        ) : null;
                      })()}
                      {schedule.clash && <span className="inline-block rounded bg-destructive px-1 text-xs font-bold text-destructive-foreground" data-testid="clash-badge"><AlertTriangle className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />Clash</span>}
                      <p className="font-semibold leading-tight break-words">{calendarText(schedule.leads?.customer_name, calendarText(schedule.leads?.service_type))}</p>
                      {height > 30 && <p className="break-words opacity-80">{calendarText(schedule.leads?.service_type)}</p>}
                      {height > 45 && <p className="opacity-60">{hhmm(schedule.start_time)}–{hhmm(schedule.end_time)}</p>}
                      {height > 60 && isInstallSchedule(schedule) && (
                        <span className="mt-0.5 inline-block"><InstallDepositChip leadId={schedule.lead_id} compact /></span>
                      )}
                    </motion.div>
                  );
                })}

                {/* Current time indicator */}
                {currentMinuteOffset > 0 && currentMinuteOffset < HOURS.length * pxPerHour && (
                  <div
                    className="absolute left-0 right-0 border-t-2 border-destructive z-20 pointer-events-none"
                    style={{ top: currentMinuteOffset }}
                  >
                    <div className="h-2 w-2 rounded-full bg-destructive -translate-y-1" />
                  </div>
                )}
              </div>
            </div>
          );
            })}
          </Fragment>

        ))}
      </div>
    </div>
  );
};

// ─── Week Timeline (compact) ───
const WeekTimeline = ({
  sales, dates, agents, schedulesMap, isAgentOnline, hasConflict, onDrop, onDragOver, onScheduleDragStart, pxPerHour, allLeads, onJobInfoClick, onQuoteClick, laneById,
  isDragging, dragOverSlot, onSlotDragEnter, onSlotDragLeave,
}: {
  sales: boolean;
  dates: Date[];
  agents: Agent[];
  laneById: Map<string, LeadLane | null>;
  schedulesMap: Map<string, Schedule[]>;
  isAgentOnline: (id: string) => boolean;
  hasConflict: (agentId: string, dateStr: string, hour: number) => boolean;
  onDrop: (e: React.DragEvent, agentId: string, dateStr: string, hour: number) => void;
  onDragOver: (e: React.DragEvent) => void;
  onScheduleDragStart: (e: React.DragEvent, schedule: Schedule) => void;
  pxPerHour: number;
  allLeads: Lead[];
  onJobInfoClick: (lead: Lead, schedule: Schedule) => void;
  onQuoteClick?: (lead: Lead) => void;
  isDragging: boolean;
  dragOverSlot: string | null;
  onSlotDragEnter: (slotKey: string) => void;
  onSlotDragLeave: () => void;
}) => {
  const COMPACT_HEIGHT = 52;
  const navigate = useNavigate();
  const laneGroups = groupAgentsByLane(agents, laneById);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse min-w-[800px]">
        <thead>
          <tr>
            <th className="border-b border-r p-2 text-xs font-semibold text-muted-foreground bg-muted/30 sticky left-0 z-10 w-36">
              Staff
            </th>
            {dates.map(d => (
              <th key={d.toISOString()} className={`border-b p-2 text-xs font-semibold ${isToday(d) ? "bg-primary/10 text-primary" : "text-muted-foreground bg-muted/30"}`}>
                {format(d, "EEE d")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {laneGroups.map(group => (

            <Fragment key={group.key ?? "unknown"}>
              {/* Lane group header row */}
              <tr>
                <td colSpan={dates.length + 1} className="border-b border-r bg-muted/20 px-2 py-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.label}
                  </span>
                </td>
              </tr>
              {group.agents.map(agent => (

            <tr key={agent.id}>
              <td className="border-b border-r p-2 bg-card sticky left-0 z-10">
                <div className="flex items-center gap-1.5">
                  <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${isAgentOnline(agent.id) ? "bg-success animate-pulse" : "bg-muted-foreground/40"}`} />
                  <span className="text-xs font-medium truncate">{agent.full_name}</span>
                  <LaneBadge lane={laneById.get(agent.id) ?? null} />
                  {isAgentOnline(agent.id) && <span className="text-xs text-success font-semibold ml-auto shrink-0">Online</span>}
                </div>
                 <p className="text-xs text-muted-foreground">{hoursLabel(dates.reduce((n, d) => n + mergedMinutes((schedulesMap.get(format(d, "yyyy-MM-dd")) || []).filter(s => s.agent_id === agent.id)), 0))} booked</p>
              </td>
              {dates.map(d => {
                const dateStr = format(d, "yyyy-MM-dd");
                const daySchedules = (schedulesMap.get(dateStr) || []).filter(s => s.agent_id === agent.id);

                return (
                  <td
                    key={dateStr}
                    className={`border-b p-1 align-top min-w-[100px] transition-all duration-150 ${
                      dragOverSlot === `${agent.id}-${dateStr}-8` && isDragging
                        ? "bg-blue-600/30 border-2 border-dashed border-blue-400"
                        : isToday(d) ? "bg-primary/5" : ""
                    }`}
                    style={{ minHeight: COMPACT_HEIGHT }}
                    onDragOver={onDragOver}
                    onDragEnter={() => onSlotDragEnter(`${agent.id}-${dateStr}-8`)}
                    onDragLeave={onSlotDragLeave}
                    onDrop={(e) => onDrop(e, agent.id, dateStr, 8)}
                  >
                    <div className="space-y-0.5">
                      {daySchedules.map(schedule => {
                        if (sales && !schedule.leads) return <BusyBlock key={schedule.id} schedule={schedule} />;
                        const status = schedule.leads?.status || "pending";
                        return (
                          <div
                            key={schedule.id}
                            draggable
                            onDragStart={(e) => onScheduleDragStart(e, schedule)}
                            className="rounded px-1.5 py-0.5 text-xs text-white cursor-pointer break-words"
                            style={{ backgroundColor: STATUS_COLORS[status] || "#6b7280" }}
                            title={schedule.clash ? `Overlaps ${schedule.clash.start}–${schedule.clash.end} with ${schedule.clash.label}` : `${calendarText(schedule.leads?.customer_name, calendarText(schedule.leads?.service_type))} ${hhmm(schedule.start_time)}–${hhmm(schedule.end_time)}`}
                            onClick={() => {
                              const lead = allLeads.find(l => l.id === schedule.lead_id);
                              if (lead) onJobInfoClick(lead, schedule);
                            }}
                          >
                            {schedule.clash && <span className="mr-1 rounded bg-destructive px-1 font-bold text-destructive-foreground" data-testid="clash-badge"><AlertTriangle className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />Clash</span>}<span className="font-medium">{hhmm(schedule.start_time)}</span> {calendarText(schedule.leads?.customer_name, calendarText(schedule.leads?.service_type))}
                            {isInstallSchedule(schedule) && (
                              <span className="ml-1 inline-block align-middle"><InstallDepositChip leadId={schedule.lead_id} compact /></span>
                            )}
                            {(() => {
                              const qLead = allLeads.find(l => l.id === schedule.lead_id);
                              return qLead && laneOf(qLead) === "sales" && onQuoteClick ? (
                                <button
                                  type="button"
                                  title="Create / open quote"
                                  className="float-right rounded bg-white/20 hover:bg-white/40 p-0.5 ml-1"
                                  onClick={(e) => { e.stopPropagation(); onQuoteClick(qLead); }}
                                >
                                  <FileText className="h-3 w-3" />
                                </button>
                              ) : null;
                            })()}
                          </div>
                        );
                      })}
                      {daySchedules.length === 0 && (
                        <div className="text-xs text-muted-foreground/40 text-center py-2">—</div>
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>
              ))}
            </Fragment>

          ))}
        </tbody>
      </table>
    </div>
  );
};

export default AdminDispatchPage;
