import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, User } from "lucide-react";
import { mapDispatchCandidates } from "@/lib/teamGroups";
import TechPickerMessage from "@/components/jobs/TechPickerMessage";
import { dispatchTechPhase } from "@/lib/techPicker";
import { useSalesRep } from "@/hooks/useSalesRep";
import { useMyBookableTechnicianIds } from "@/hooks/useMyBookableTechnicianIds";
import { bookableForCaller, NO_TECHS_ASSIGNED } from "@/lib/salesTechAccess";
import { useClashGuard } from "@/components/scheduling/ClashGuard";
import { fromMinutes, jobMinutes, sastParts, toMinutes } from "@/lib/schedulingDefaults";
import AvailabilityPicker from "@/components/scheduling/AvailabilityPicker";
import { surveyDispatchBlock } from "@/lib/siteSurvey/dispatchGuard";

/**
 * The Jobs board's Assign Technician dialog (moved here unchanged so the
 * job detail page can reuse it). Saves the job's technician: updates the
 * existing primary/internal assignment (or inserts one). Assigning never
 * changes the job status; "dispatched" (en route) only comes from the tech's
 * "On my way" or the office's "Mark en route".
 */
const AssignTechDialog = ({ jobId, onClose, availableOnly = false, dayCounts = {} }: {
  jobId: string | null; onClose: () => void; availableOnly?: boolean; dayCounts?: Record<string, number>;
}) => {
  const { companyId, loading: companyLoading, error: companyError, reload: reloadCompany } = useUserCompanyId();
  const { user } = useAuth();
  const { isSalesRep } = useSalesRep();
  const bookable = useMyBookableTechnicianIds();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedTechId, setSelectedTechId] = useState("");
  const [assignNotes, setAssignNotes] = useState("");
  const assignJobId = jobId;
  const showAvailableOnly = availableOnly;
  const techDayCounts = dayCounts;
  const setAssignJobId = (_: null) => onClose();
  const { confirmBooking, dialog: clashDialog } = useClashGuard();

  /** Clash check over the job's scheduled_for + estimated_duration (SAST). */
  const checkClash = async (jobId: string, techId: string) => {
    const { data: job } = await supabase.from("jobs").select("scheduled_for, estimated_duration, job_type").eq("id", jobId).maybeSingle();
    if (!(job as any)?.scheduled_for) return true;
    const { date, time } = sastParts((job as any).scheduled_for);
    return confirmBooking({
      profileId: techId, date, start: time, end: fromMinutes(toMinutes(time) + jobMinutes(job as any)),
      excludeJobId: jobId, entity: { type: "job", id: jobId },
    });
  };
  const { data: surveyBlock } = useQuery({
    queryKey: ["assign-survey-block", jobId],
    enabled: !!jobId,
    queryFn: () => surveyDispatchBlock(jobId!),
  });
  // S5: the job's slot + location for the ranked picker (read-only).
  const { data: jobSlot } = useQuery({
    queryKey: ["assign-tech-job-slot", jobId],
    enabled: !!jobId,
    queryFn: async () => {
      const { data } = await supabase.from("jobs").select("scheduled_for, estimated_duration, job_type, lat, lng").eq("id", jobId!).maybeSingle();
      const j = data as any;
      if (!j?.scheduled_for) return null;
      const { date, time } = sastParts(j.scheduled_for);
      return { date, time, minutes: jobMinutes(j), lat: j.lat != null ? Number(j.lat) : null, lng: j.lng != null ? Number(j.lng) : null };
    },
  });
  // Fetch available techs: internal staff + affiliated independents + network
  const techsQ = useQuery({
    queryKey: ["dispatch-techs", companyId],
    queryFn: async () => {
      // Only the people who may be offered a job (company + connected freelance technicians)
      const { data, error } = await supabase.rpc("dispatchable_technicians" as any, { _company_id: companyId! });
      if (error) throw error;
      return mapDispatchCandidates(data as any) as any[];
    },
    enabled: !!companyId,
    staleTime: 0,
  });
  const techs = techsQ.data ?? [];
  const techPhase = dispatchTechPhase({
    companyId,
    companyLoading,
    companyError: !!companyError,
    isPending: techsQ.isPending,
    isFetching: techsQ.isFetching,
    isError: techsQ.isError,
    count: techs.length,
  });

  // Fetch availability for all techs
  const { data: availability = {} } = useQuery({
    queryKey: ["dispatch-availability", techs.map((t: any) => t.id).join(",")],
    queryFn: async () => {
      if (techs.length === 0) return {};
      const ids = techs.map((t: any) => t.id);
      const now = new Date();
      const dow = now.getDay();
      const currentTime = now.toTimeString().slice(0, 8);

      const { data } = await supabase
        .from("agent_availability")
        .select("agent_id, is_available, start_time, end_time")
        .in("agent_id", ids)
        .eq("day_of_week", dow);

      const result: Record<string, boolean> = {};
      ids.forEach((id: string) => { result[id] = false; });
      (data || []).forEach((row: any) => {
        result[row.agent_id] = row.is_available && row.start_time <= currentTime && row.end_time >= currentTime;
      });
      return result;
    },
    enabled: techs.length > 0,
    refetchInterval: 60000,
  });

  // Assign tech mutation
  const assignMutation = useMutation({
    mutationFn: async ({ jobId, techId }: { jobId: string; techId: string }) => {
      const surveyBlock = await surveyDispatchBlock(jobId);
      if (surveyBlock) throw new Error(surveyBlock.reason);
      const tech = techs.find((t: any) => t.id === techId);
      const { data: existing, error: exErr } = await supabase
        .from("assignments")
        .select("id")
        .eq("job_id", jobId)
        .in("assignment_type", ["primary", "internal", "affiliated", "network"])
        .order("created_at", { ascending: true })
        .limit(1);
      if (exErr) throw exErr;
      if (existing?.[0]) {
        const { data: upd, error } = await supabase.from("assignments").update({
          profile_id: techId,
          assigned_by: user?.id || null,
          assignment_type: tech?.assignment_type || "internal",
          ...(assignNotes ? { notes: assignNotes } : {}),
        } as any).eq("id", existing[0].id).select("id");
        if (error) throw error;
        if (!upd?.length) throw new Error("Not saved: you don't have permission to change this job's technician.");
      } else {
        const { error } = await supabase.from("assignments").insert({
          job_id: jobId,
          profile_id: techId,
          assigned_by: user?.id || null,
          assignment_type: tech?.assignment_type || "internal",
          notes: assignNotes || null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast({ title: "Technician assigned" });
      queryClient.invalidateQueries({ queryKey: ["jobs-dispatch"] });
      queryClient.invalidateQueries({ queryKey: ["job-detail"] });
      queryClient.invalidateQueries({ queryKey: ["job-detail-tech"] });
      queryClient.invalidateQueries({ queryKey: ["lead-job-tech"] });
      queryClient.invalidateQueries({ queryKey: ["dispatch-cards"] });
      setAssignJobId(null);
      setSelectedTechId("");
      setAssignNotes("");
    },
    onError: (err: any) => toast({ title: "Assignment failed", description: err.message, variant: "destructive" }),
  });

  // Group techs for assign modal
  const visibleTechs = useMemo(() => {
    if (!isSalesRep) return techs;
    if (bookable.loading) return [];
    return bookableForCaller(techs, true, bookable.failed ? [] : bookable.ids);
  }, [techs, isSalesRep, bookable.loading, bookable.failed, bookable.ids]);
  const techGroups = useMemo(() => {
    const filterFn = (t: any) => !showAvailableOnly || availability[t.id];
    const internal = visibleTechs.filter((t: any) => t.assignment_type === "internal" && filterFn(t));
    const affiliated = visibleTechs.filter((t: any) => t.assignment_type === "affiliated" && filterFn(t));
    const network = visibleTechs.filter((t: any) => t.assignment_type === "network" && filterFn(t));
    return { internal, affiliated, network };
  }, [visibleTechs, showAvailableOnly, availability]);
  const salesTechEmpty = isSalesRep && !bookable.loading && visibleTechs.length === 0;
  return (
    <>
      {/* Assign Tech Modal */}
      <Dialog open={!!assignJobId} onOpenChange={open => { if (!open) setAssignJobId(null); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Assign Technician</DialogTitle>
            <DialogDescription>Select a technician to assign to this job</DialogDescription>
          </DialogHeader>
          {surveyBlock && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-100" data-testid="assign-survey-block">
              {surveyBlock.reason}{surveyBlock.leadId && <> <a className="underline" href={`/admin/visits/${surveyBlock.leadId}/survey`}>Open the survey</a></>}
            </p>
          )}
          <div className="space-y-4">
            {(techPhase === "loading" || techPhase === "error" || techPhase === "empty") && (
              <TechPickerMessage phase={techPhase} onRetry={() => { reloadCompany(); void techsQ.refetch(); }} />
            )}
            {salesTechEmpty && (
              <p className="text-sm text-muted-foreground" data-testid="no-techs-assigned">{NO_TECHS_ASSIGNED}</p>
            )}
            {assignJobId && jobSlot === null && (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                This job has no date yet, so it won't show on the schedule until a date is set.
              </p>
            )}
            {jobSlot && assignJobId && (
              <AvailabilityPicker lane="service" date={jobSlot.date} startTime={jobSlot.time} minutes={jobSlot.minutes}
                lat={jobSlot.lat} lng={jobSlot.lng} excludeJobId={assignJobId} selectedId={selectedTechId}
                onSelect={(id) => setSelectedTechId(id)} />
            )}
            {[
              { label: "Internal Staff", items: techGroups.internal },
              { label: "Affiliated Independents", items: techGroups.affiliated },
              { label: "Network Independents", items: techGroups.network },
            ].map(group => group.items.length > 0 && (
              <div key={group.label}>
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">{group.label}</Label>
                <div className="space-y-1 mt-1">
                  {group.items.map((tech: any) => (
                    <button
                      key={tech.id}
                      onClick={() => setSelectedTechId(tech.id)}
                      className={`w-full flex items-center justify-between p-2 rounded-lg text-sm transition-colors ${
                        selectedTechId === tech.id ? "bg-primary/10 border border-primary" : "hover:bg-muted"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${availability[tech.id] ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
                        <User className="h-4 w-4 text-muted-foreground" />
                        <span className="text-foreground">{tech.full_name}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">{techDayCounts[tech.id] || 0} today</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div>
              <Label>Notes (optional)</Label>
              <Textarea value={assignNotes} onChange={e => setAssignNotes(e.target.value)} placeholder="Assignment notes..." rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignJobId(null)}>Cancel</Button>
            <Button
              disabled={!selectedTechId || assignMutation.isPending || !!surveyBlock}
              onClick={async () => {
                if (!assignJobId) return;
                if (!(await checkClash(assignJobId, selectedTechId))) return;
                assignMutation.mutate({ jobId: assignJobId, techId: selectedTechId });
              }}
            >
              {assignMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {clashDialog}
    </>
  );
};

export default AssignTechDialog;
