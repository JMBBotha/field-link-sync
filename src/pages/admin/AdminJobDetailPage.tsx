import { BalanceDueBlockForJob } from "@/components/invoicing/BalanceDueBlock";
import { storedPin, coordsFromText } from "@/lib/mapPin";
import { FinalInvoiceCTAForJob } from "@/components/invoicing/FinalInvoiceCTA";
import { useUndoAction } from "@/components/shared/StatusUndo";
import { useNavigate, useParams } from "react-router-dom";
import { useSalesRep } from "@/hooks/useSalesRep";
import { assignedLabel } from "@/lib/assignedLabel";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { jobTypeLabel } from "@/lib/jobTypes";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  MapPin,
  CalendarDays,
  User,
  FileText,
  Clock,
  Loader2,
  Image as ImageIcon,
  Play,
  CheckCircle2,
  Phone,
  Navigation,
} from "lucide-react";
import { format } from "date-fns";
import { useState } from "react";
import RequireRole from "@/components/RequireRole";
import AssignTechDialog from "@/components/jobs/AssignTechDialog";
import { useRole } from "@/hooks/useRole";
import JobActivityTimeline from "@/components/jobs/JobActivityTimeline";
import JobPhotosCard from "@/components/jobs/JobPhotosCard";
import JobLinkedPhotos from "@/components/jobs/JobLinkedPhotos";
import JobMaterialsDrawdown from "@/components/stock/JobMaterialsDrawdown";
import JobUnitStockSection from "@/components/purchasing/JobUnitStockSection";
import AddJobPhotosButton from "@/components/jobs/AddJobPhotosButton";
import EditJobDetailsSheet from "@/components/jobs/EditJobDetailsSheet";
import { editableJobFields, canAddJobPhotos } from "@/lib/jobEdit";
import { MarkCompletedDialog, ReopenJobDialog } from "@/components/jobs/JobAdminStatusDialogs";
import { useJobPermissions } from "@/hooks/useJobPermissions";
import { jobActionBar, completedLabel } from "@/lib/jobActionBar";
import { useOfflineContext } from "@/contexts/OfflineContext";
import { useToast } from "@/hooks/use-toast";
import { JobDetailSkeleton } from "@/components/ui/skeletons";
import EntityDetailsForm from "@/components/entity/EntityDetailsForm";
import TechLocationBlock from "@/components/jobs/TechLocationBlock";
import JobHeaderPills from "@/components/jobs/JobHeaderPills";
import AdminBackfillPanel from "@/components/jobs/AdminBackfillPanel";
import LoggedWorkPanel from "@/components/jobs/LoggedWorkPanel";
import JobRunCard from "@/components/scheduling/JobRunCard";
import { useJobVisits } from "@/components/jobs/JobVisits";
import { JobVisitsSection } from "@/components/jobs/BookingVisits";
import DepositPaymentChip from "@/components/shared/DepositPaymentChip";
import { attachPaymentTotals } from "@/lib/depositInvoice";
import { jobStatusPatch, formatJohannesburg } from "@/lib/jobTimes";
import BookingConfirmationEmail from "@/components/jobs/BookingConfirmationEmail";
import { SalesJobLook } from "@/components/v8/roleHome/LiveHomes";
import StaffMoreMenu from "@/components/jobs/StaffMoreMenu";
import CancelJobDialog from "@/components/jobs/CancelJobDialog";
import { isCancelledStatus, reopenCancelledJob, JOB_LIST_QUERY_KEYS } from "@/lib/cancelJob";
import CallNotes from "@/components/jobs/CallNotes";
import { isCallDump } from "@/lib/callSummary";
import JobProgressPanel from "@/components/jobs/JobProgressPanel";
import { jobSteps, markStepAction } from "@/lib/jobProgress";
import ReviewRequestJobActions from "@/components/jobs/ReviewRequestJobActions";
import UnitDocGateDialog from "@/components/lifecycle/UnitDocGateDialog";
import { jobCompletionNeedsGate } from "@/lib/ensureUnitDocs";
import { Suspense } from "react";
import { lazyRetry } from "@/lib/chunkReload";
const PreVisitSalesBriefLive = lazyRetry(() => import("@/components/sales/PreVisitSalesBriefCard"));

const STATUS_COLORS: Record<string, string> = {
  scheduled: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  dispatched: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  in_progress: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  completed: "bg-muted text-muted-foreground",
  cancelled: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
};

const PRIORITY_VARIANT: Record<string, "destructive" | "default" | "secondary" | "outline"> = {
  urgent: "destructive",
  high: "destructive",
  normal: "secondary",
  low: "outline",
};

const jhbDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) : null);
const jhbTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit" }) : null);

const AdminJobDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isOnline } = useOfflineContext();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [markOpen, setMarkOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const statusUndo = useUndoAction();
  const { canAccessAdmin, isAdmin } = useRole();
  const { isSalesRep } = useSalesRep();
  const { data: jobPerms } = useJobPermissions(id);
  const jobVisitsQ = useJobVisits(id ?? "");

  const { data: assignedTech } = useQuery({
    queryKey: ["job-detail-tech", id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from("assignments")
        .select("id, profile_id, status, created_at, profiles!assignments_profile_id_fkey(full_name)")
        .eq("job_id", id!)
        .order("created_at", { ascending: true })
        .limit(1);
      const a: any = data?.[0];
      return a ? { id: a.id, profileId: a.profile_id as string, name: (a.profiles?.full_name || "").trim() || "Technician" } : null;
    },
  });

  const { data: job, isLoading } = useQuery({
    queryKey: ["job-detail", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("jobs")
        .select(
          "*, customers(id, name, first_name, email, phone), customer_locations!jobs_location_id_fkey(id, label, address), invoices!jobs_invoice_id_fkey(id, invoice_number, status, grand_total)"
        )
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Why / when a cancelled job was cancelled (logged by cancel_job).
  // Must stay AFTER the job query above: it reads "job", and a const read before its
  // declaration throws "Cannot access 'job' before initialization" (job pages broke, 15 Dec 2026).
  const { data: cancelInfo = null } = useQuery({
    queryKey: ["job-cancel-info", id, (job as any)?.status],
    enabled: !!id && isCancelledStatus((job as any)?.status),
    queryFn: async () => {
      const { data } = await (supabase.from("job_activity_log") as any)
        .select("details, created_at")
        .eq("job_id", id!).in("action", ["job_cancelled", "visit_cancelled"])
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!data) return null;
      const d = data.details || {};
      return [d.reason, d.note && d.note !== d.reason ? d.note : null,
        new Date(data.created_at).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" })]
        .filter(Boolean).join(" · ") || null;
    },
  });


  const rawInvoice: any = (job as any)?.invoices ?? null;
  const { data: depositInvoice } = useQuery({
    queryKey: ["job-detail-invoice-payments", rawInvoice?.id],
    enabled: !!rawInvoice?.id,
    queryFn: async () => (await attachPaymentTotals([{ ...rawInvoice }]))[0],
  });

  // Quote / build path: light summary when the job carries quote_id
  const quoteId: string | null = (job as any)?.quote_id ?? null;
  const { data: quoteSummary } = useQuery({
    queryKey: ["job-quote-summary", quoteId],
    enabled: !!quoteId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_quote_summary", { p_quote_id: quoteId! });
      if (error) throw error;
      return ((data as any[])?.[0] ?? null) as
        | { id: string; quote_number: string; status: string; total: number | null; customer_name: string | null }
        | null;
    },
  });

  const [gateOpen, setGateOpen] = useState(false);
  const changeStatus = async (nextStatus: "in_progress" | "completed") => {
    if (!id || !job) return;
    if (nextStatus === "completed" && job.company_id) {
      const blocked = await jobCompletionNeedsGate({ companyId: job.company_id, job: { id: job.id, job_type: (job as any).job_type, quote_id: (job as any).quote_id } });
      if (blocked) { setGateOpen(true); return; }
    }
    setPendingStatus(nextStatus);
    const prevStatus = (job.status as string) ?? null;

    const detailKey = ["job-detail", id];
    const prevDetail = qc.getQueryData<any>(detailKey);
    const prevLists = qc.getQueriesData<any[]>({ queryKey: ["jobs"] });

    // Optimistic patch
    qc.setQueryData(detailKey, (prev: any) =>
      prev ? { ...prev, status: nextStatus } : prev,
    );
    prevLists.forEach(([k, list]) => {
      if (!Array.isArray(list)) return;
      qc.setQueryData(
        k,
        list.map((j: any) => (j.id === id ? { ...j, status: nextStatus } : j)),
      );
    });

    try {
      // Times are set server-side by trg_set_job_status_times.
      const { error } = await supabase.from("jobs").update(jobStatusPatch(nextStatus)).eq("id", id);
      if (error) throw error;
      const entry = statusUndo.record({
        entity_type: "job", entity_id: id, field: "status", old_value: prevStatus, new_value: nextStatus,
        label: job.title || "Job", company_id: job.company_id ?? null,
      });
      toast({ title: nextStatus === "in_progress" ? "Job started" : "Job completed", action: statusUndo.action(entry) });
      qc.invalidateQueries({ queryKey: detailKey });
      qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (err: any) {
      // Rollback
      if (prevDetail) qc.setQueryData(detailKey, prevDetail);
      prevLists.forEach(([k, v]) => qc.setQueryData(k, v));
      toast({
        title: "Couldn't update job",
        description: err.message || "Reverted.",
        variant: "destructive",
      });
    } finally {
      setPendingStatus(null);
    }
  };

  if (isLoading) {
    return <JobDetailSkeleton />;
  }

  if (!job) {
    return (
      <div className="p-6 max-w-2xl mx-auto space-y-4">
        <Card className="rounded-2xl">
          <CardContent className="p-8 text-center text-muted-foreground">
            Job not found or you don't have access.
          </CardContent>
        </Card>
      </div>
    );
  }

  const j: any = job;
  const reopenCancelled = async () => {
    setCancelBusy(true);
    try {
      await reopenCancelledJob(j.id);
      toast({ title: "Job reopened", description: "It's back in the active Jobs lists." });
      JOB_LIST_QUERY_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      qc.invalidateQueries({ queryKey: ["job-detail", id] });
    } catch (e: any) {
      toast({ title: "Couldn't reopen the job", description: e?.message, variant: "destructive" });
    } finally {
      setCancelBusy(false);
    }
  };
  // Sales logins can't change status themselves (server trigger), unless assigned as the tech.
  const bar = jobActionBar(j.status, jobPerms, !isSalesRep || !!jobPerms?.tech);
  const location = j.customer_locations;
  const invoice = depositInvoice ?? j.invoices;
  // Design 07: progress steps from existing fields; "Mark step done" only runs the same status change as the hero button.
  const steps = jobSteps({ status: j.status, lead_id: j.lead_id, quote_id: (j as any).quote_id, scheduled_for: (j as any).scheduled_for, started_at: j.started_at, completed_at: j.completed_at, created_at: (j as any).created_at, invoice: j.invoices ?? null });
  const stepAction = markStepAction(steps, isCancelledStatus(j.status));
  const canMarkStep = isAdmin && !!stepAction && ((stepAction === "in_progress" && bar.primary === "start") || (stepAction === "completed" && bar.primary === "complete"));

  const office = (
    <div className="pb-28 md:pb-24">
      <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4 has-sticky-action-bar">
        {/* Header */}
        <div className="flex items-center gap-2">
          {/* One back arrow: the shared header BackButton (Johan 31 Oct). */}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-sm font-medium" data-testid="job-tech">
              {assignedTech ? assignedLabel(assignedTech.name, jhbDate((job as any)?.scheduled_for), jhbTime((job as any)?.scheduled_for)) : <span className="text-muted-foreground">No tech yet</span>}
            </span>
            {editableJobFields(jobPerms).any && (
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => setEditOpen(true)} data-testid="job-edit">Edit</Button>
            )}
            {(jobPerms?.admin || jobPerms?.rep || (canAccessAdmin && !isSalesRep)) && !["completed", "cancelled", "canceled"].includes(j.status) && (
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => setCancelOpen(true)} data-testid="job-cancel">Cancel job</Button>
            )}
            {canAccessAdmin && !isSalesRep && (assignedTech ? (
              <StaffMoreMenu
                testId="job-more"
                label="More"
                align="end"
                triggerClassName="inline-flex h-9 shrink-0 cursor-pointer list-none items-center rounded-md border px-3 text-sm"
                items={[{ label: "Reassign tech", testId: "job-reassign", onSelect: () => setAssignOpen(true) }]}
              />
            ) : (
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => setAssignOpen(true)}>Assign tech</Button>
            ))}
          </div>
        </div>
        <AssignTechDialog jobId={assignOpen ? j.id : null} onClose={() => setAssignOpen(false)} />

        {/* Job header: V8 navy card (Johan 14:04, appearance only) */}
        <div className="rounded-2xl bg-[#136386] dark:bg-[#2B3138] p-4 text-white sm:p-5" data-testid="job-hero">
          <h1 className="text-xl md:text-2xl font-semibold leading-tight break-words">{j.title}</h1>
          <JobHeaderPills status={j.status} priority={j.priority} typeLabel={j.job_type ? jobTypeLabel(j.job_type) : null} statusClass={STATUS_COLORS[j.status]}
            stageAction={!isAdmin ? null : bar.primary === "start" ? { label: "Start job (On site)", onClick: () => changeStatus("in_progress"), busy: pendingStatus !== null } : bar.primary === "complete" ? { label: "Mark done", onClick: () => changeStatus("completed"), busy: pendingStatus !== null } : null} />
          {(j.customers?.name || location?.label || location?.address) && (
            <p className="mt-1.5 text-sm text-[#EAF6FC] break-words">{[j.customers?.name, location?.label, location?.address].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <JobProgressPanel steps={steps} busy={pendingStatus !== null}
          markLabel={stepAction === "in_progress" ? "Mark step done: on site" : stepAction === "completed" ? "Mark step done: finished" : undefined}
          onMarkDone={canMarkStep && stepAction ? () => changeStatus(stepAction) : null} />
        {isCancelledStatus(j.status) && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-300" data-testid="job-cancelled-banner">
            <span className="font-semibold">Cancelled</span>
            {cancelInfo && <span>· {cancelInfo}</span>}
            {(jobPerms?.admin || jobPerms?.rep || (canAccessAdmin && !isSalesRep)) && (
              <Button variant="outline" size="sm" className="ml-auto shrink-0" onClick={() => void reopenCancelled()} disabled={cancelBusy} data-testid="reopen-cancelled-top">Reopen job</Button>
            )}
          </div>
        )}
        <BalanceDueBlockForJob job={j as any} />
        <FinalInvoiceCTAForJob customerId={j.customers?.id ?? j.customer_id} job={j as any} />
        {canAccessAdmin && !isSalesRep && j.status === "completed" && (
          <ReviewRequestJobActions job={j as any} />
        )}

        <TechLocationBlock jobId={j.id} />

        <Suspense fallback={null}>
          <PreVisitSalesBriefLive
            jobId={j.id}
            quoteHref={j.quote_id ? `/admin/estimates/${j.quote_id}` : `/admin/quotes?leadId=${j.lead_id || ""}`}
          />
        </Suspense>

        {/* Job info */}
        <Card className="rounded-2xl">
          <CardContent className="p-4 md:p-5 space-y-3">
            <EntityDetailsForm
              entityType="job"
              entityId={j.id}
              initialData={j}
              visibleFields={[
                "title",
                "status",
                "priority",
                "job_type",
                "scheduled_for",
                "estimated_duration",
                "address",
                ...(isCallDump(j.description) ? [] : ["description"]),
              ]}
            />
            {isCallDump(j.description) && <CallNotes notes={j.description} />}

            <div className="grid gap-2 text-sm">
              {j.customers?.name && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <User className="h-4 w-4 shrink-0" />
                  <button
                    onClick={() => navigate(`/admin/customers/${j.customers.id}`)}
                    className="text-foreground hover:underline text-left"
                  >
                    {j.customers.name}
                  </button>
                  {j.customers.phone && <span className="text-xs">· {j.customers.phone}</span>}
                </div>
              )}
              {(location?.label || location?.address) && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="text-foreground">
                    {location?.label ? <strong>{location.label}</strong> : null}
                    {location?.address && (
                      <>
                        {location?.label ? " · " : ""}
                        {location.address}
                      </>
                    )}
                  </span>
                </div>
              )}
              {formatJohannesburg(j.started_at) && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Play className="h-4 w-4 shrink-0" />
                  <span>Started: <span className="text-foreground">{formatJohannesburg(j.started_at)}</span></span>
                </div>
              )}
              {formatJohannesburg(j.completed_at) && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Completed: <span className="text-foreground">{formatJohannesburg(j.completed_at)}</span></span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Multi-day run progress (Day N of M, % done, expected end) */}
        {/* Old "N-day" run card only when there are no per-day visits (Johan 1 Nov) */}
        {!(j.lead_id && jobVisitsQ.data?.length) && <JobRunCard jobId={j.id} />}

        {/* Visits: each day with its own hours, plus total, Edit and Add return visit */}
        {j.lead_id && <JobVisitsSection jobId={j.id} companyId={j.company_id} perms={{ admin: !!jobPerms?.admin, rep: !!jobPerms?.rep }} onEdit={() => setEditOpen(true)} />}

        {/* Linked invoice */}
        {invoice?.id && (
          <Card className="rounded-2xl">
            <CardContent className="p-4 md:p-5 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">
                  Linked Invoice
                </div>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="font-semibold">{invoice.invoice_number || "Invoice"}</span>
                  <DepositPaymentChip invoice={invoice} className="text-xs" />
                  {typeof invoice.grand_total === "number" && (
                    <span className="text-sm text-muted-foreground">
                      R {invoice.grand_total.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => navigate(`/admin/invoices/${invoice.id}`)}
              >
                <FileText className="h-4 w-4" /> View Invoice
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Quote / Build path */}
        {quoteId && quoteSummary && (
          <Card className="rounded-2xl">
            <CardContent className="p-4 md:p-5 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">
                  Quote / Build Path
                </div>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="font-semibold">{quoteSummary.quote_number || "Quote"}</span>
                  <Badge variant="secondary" className="text-xs">
                    {(quoteSummary.status || "draft").replace(/_/g, " ")}
                  </Badge>
                  {typeof quoteSummary.total === "number" && (
                    <span className="text-sm text-muted-foreground">
                      R {quoteSummary.total.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}
                    </span>
                  )}
                  {quoteSummary.customer_name && (
                    <span className="text-xs text-muted-foreground">· {quoteSummary.customer_name}</span>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => navigate(`/admin/estimates/${quoteId}`)}
              >
                <FileText className="h-4 w-4" /> Open estimate
              </Button>
            </CardContent>
          </Card>
        )}

        {canAccessAdmin && !isSalesRep && j.status !== "completed" && j.status !== "cancelled" && (
          <div className="flex justify-end"><BookingConfirmationEmail jobId={j.id} disabled={!(j as any).scheduled_for} /></div>
        )}

        {/* Materials draw-down from the quote (stock-from-invoices) */}
        <JobMaterialsDrawdown jobId={j.id} />

        {canAccessAdmin && !isSalesRep && (
          <JobUnitStockSection
            jobId={j.id}
            quoteId={j.quote_id}
            companyId={j.company_id}
            client={(Array.isArray(j.customers) ? j.customers[0]?.name : j.customers?.name) || null}
            title={j.title}
            scheduledFor={j.scheduled_for}
            jobType={j.job_type}
            enabled
          />
        )}

        {/* Quote, invoice, site visit, and customer-site pictures. Read from where they already live. */}
        <JobLinkedPhotos jobId={j.id} jobLeadId={j.lead_id} />

        {/* Photos: Site / Before / After with counts (Johan 31 Oct) */}
        {j.lead_id && (
          <Card className="rounded-2xl scroll-mt-20" id="job-photos">
            <CardContent className="p-4 md:p-5">
              <JobPhotosCard leadId={j.lead_id} addSlot={canAddJobPhotos(jobPerms, canAccessAdmin && !isSalesRep) ? <AddJobPhotosButton leadId={j.lead_id} defaultType={j.status === "completed" || j.status === "in_progress" ? "after" : "before"} /> : null} />
            </CardContent>
          </Card>
        )}

        {/* Private supplier documents (office only) */}

        {/* Same book / log / correct choices as Book a job. Not only inside Add on behalf of tech. */}
        {isAdmin && (
          <Card className="rounded-2xl">
            <CardContent className="p-4 md:p-5">
              <LoggedWorkPanel surface="job" canLogPast job={{ id: j.id, title: j.title, leadId: j.lead_id ?? null, companyId: j.company_id, customerId: j.customer_id, jobType: j.job_type }} customerId={j.customer_id} companyId={j.company_id} />
            </CardContent>
          </Card>
        )}

        {/* Admin backfill on behalf of tech (Johan t1929u) */}
        {isAdmin && (
          <Card className="rounded-2xl">
            <CardContent className="p-4 md:p-5">
              <AdminBackfillPanel jobId={j.id} leadId={j.lead_id ?? null} companyId={j.company_id} defaultTechId={assignedTech?.profileId ?? null} />
            </CardContent>
          </Card>
        )}

        {/* Notes + activity */}
        <Card className="rounded-2xl">
          <CardContent className="p-4 md:p-5">
            <JobActivityTimeline jobId={j.id} />
          </CardContent>
        </Card>
      </div>

      {/* Sticky action bar follows the job status (Johan 31 Oct) */}
      {(
        <div className="sticky-action-bar">
          <div className="sticky-action-bar-inner">
            {/* Quick action: Call customer */}
            {j.customers?.phone ? (
              <a
                href={`tel:${j.customers.phone}`}
                aria-label="Call customer"
                className="sticky-action-icon"
              >
                <Phone className="h-5 w-5 text-primary" />
              </a>
            ) : (
              <button aria-label="No phone" disabled className="sticky-action-icon">
                <Phone className="h-5 w-5" />
              </button>
            )}

            {/* Quick action: Navigate (opens native maps) */}
            {(() => {
              const addr = j.address || location?.address;
              // Exact pin first (job lat/lng or coordinates in the description), typed address last.
              const pin = storedPin((j as any).lat, (j as any).lng) || coordsFromText((j as any).description);
              const href = pin
                ? `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`
                : addr ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}` : null;
              return href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Navigate to job"
                  className="sticky-action-icon"
                >
                  <Navigation className="h-5 w-5 text-primary" />
                </a>
              ) : (
                <button aria-label="No address" disabled className="sticky-action-icon">
                  <Navigation className="h-5 w-5" />
                </button>
              );
            })()}

            {bar.primary === "start" && (
              <Button
                className="sticky-action-primary bg-[#C2410C] hover:bg-[#9A3412] text-white"
                onClick={() => changeStatus("in_progress")}
                disabled={pendingStatus !== null}
              >
                {pendingStatus === "in_progress" ? (
                  <><Loader2 className="h-5 w-5 animate-spin" /> Saving…</>
                ) : (
                  <><Play className="h-5 w-5" /> Start Job</>
                )}
              </Button>
            )}
            {bar.primary === "complete" && (
              <Button
                className="sticky-action-primary bg-[#C2410C] hover:bg-[#9A3412] text-white"
                onClick={() => changeStatus("completed")}
                disabled={pendingStatus !== null}
              >
                {pendingStatus === "completed" ? (
                  <><Loader2 className="h-5 w-5 animate-spin" /> Saving…</>
                ) : (
                  <><CheckCircle2 className="h-5 w-5" /> Complete Job</>
                )}
              </Button>
            )}
            {bar.canMarkCompleted && (
              <Button
                variant={bar.primary ? "outline" : "default"}
                className={bar.primary ? "min-h-[48px] px-2 text-sm shrink-0" : "sticky-action-primary bg-[#C2410C] hover:bg-[#9A3412] text-white"}
                onClick={() => setMarkOpen(true)}
                data-testid="mark-completed-btn"
              >
                <CheckCircle2 className="h-5 w-5" /> {bar.primary ? "Mark done" : "Mark completed"}
              </Button>
            )}
            {bar.completedBadge && (
              <div className="sticky-action-primary flex items-center justify-center gap-1.5 rounded-xl bg-green-50 text-green-800 border border-green-200 text-xs leading-tight font-semibold px-2 dark:bg-green-950/40 dark:text-green-300 dark:border-green-900" data-testid="completed-badge">
                <CheckCircle2 className="h-5 w-5" /> {completedLabel((j as any).completed_at)}
              </div>
            )}
            {bar.canReopen && (
              <Button variant="outline" className="min-h-[48px] px-3" onClick={() => setReopenOpen(true)} data-testid="reopen-btn">Reopen</Button>
            )}
            {isCancelledStatus(j.status) && (jobPerms?.admin || jobPerms?.rep || (canAccessAdmin && !isSalesRep)) && (
              <Button variant="outline" className="min-h-[48px] px-3" onClick={() => void reopenCancelled()} disabled={cancelBusy} data-testid="reopen-cancelled-btn">Reopen job</Button>
            )}
          </div>
        </div>
      )}
      <MarkCompletedDialog key={`mc-${markOpen}`} jobId={j.id} open={markOpen} onOpenChange={setMarkOpen} suggestedAt={(j as any).scheduled_for} companyId={j.company_id} jobType={(j as any).job_type} quoteId={(j as any).quote_id} />
      {j.company_id && <UnitDocGateDialog open={gateOpen} onOpenChange={setGateOpen} companyId={j.company_id} jobId={j.id} quoteId={(j as any).quote_id} onCleared={() => { setGateOpen(false); void changeStatus("completed"); }} />}
      {editableJobFields(jobPerms).any && (
        <EditJobDetailsSheet key={`ej-${editOpen}`} open={editOpen} onOpenChange={setEditOpen} jobId={j.id} companyId={j.company_id}
          scheduledFor={j.scheduled_for ?? null} techId={assignedTech?.profileId ?? null} perms={{ admin: !!jobPerms?.admin, rep: !!jobPerms?.rep }} hasLead={!!j.lead_id} />
      )}
      <ReopenJobDialog key={`ro-${reopenOpen}`} jobId={j.id} open={reopenOpen} onOpenChange={setReopenOpen} />
      <CancelJobDialog jobId={j.id} jobTitle={j.title} open={cancelOpen} onOpenChange={setCancelOpen} />
    </div>
  );
  if (isSalesRep) {
    return (
      <>
        <SalesJobLook job={j} techName={assignedTech?.name || null} />
        <div className="mx-auto max-w-3xl px-4 pb-4">
          <Suspense fallback={null}>
            <PreVisitSalesBriefLive
              jobId={j.id}
              quoteHref={j.quote_id ? `/admin/estimates/${j.quote_id}` : `/admin/quotes?leadId=${j.lead_id || ""}`}
            />
          </Suspense>
        </div>
        <details className="mx-auto max-w-3xl px-4 pb-28" data-testid="sales-job-more">
          <summary className="cursor-pointer py-3 text-sm font-semibold">Office detail</summary>
          {office}
        </details>
      </>
    );
  }
  return office;
};

const AdminJobDetailPageGuarded = () => (
  <RequireRole allowedRoles={["admin", "dispatcher", "field_agent"]}>
    <AdminJobDetailPage />
  </RequireRole>
);

export default AdminJobDetailPageGuarded;
