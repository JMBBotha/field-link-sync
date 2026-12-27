import { useEffect, useRef, useState } from "react";
import { useFlConfirm } from "./FlConfirmDialog";
import { readSendReply, sastTime, waitForSendResult } from "@/lib/quoteEmailSend";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, ReceiptText, HardHat, CheckCircle2, ArrowRight, Copy, Mail, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useLaneStaff } from "@/hooks/useLaneStaff";
import { ensureDepositInvoiceForQuote, fetchQuoteInvoice, depositPercentOf } from "@/lib/depositInvoice";
import DepositPaymentChip, { isDepositCleared, isInvoicePaidInFull } from "@/components/shared/DepositPaymentChip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { publicQuoteUrl } from "@/lib/publicAppUrl";
import { useClashGuard } from "@/components/scheduling/ClashGuard";
import { DEFAULT_JOB_MINUTES, endTimeFor, minutesToInterval } from "@/lib/schedulingDefaults";
import DurationPicker from "@/components/scheduling/DurationPicker";
import MultiDayPicker, { multiDayBlocked, useDaysPlan } from "@/components/scheduling/MultiDayPicker";
import { useRole } from "@/hooks/useRole";
import { useQuoteLabourMinutes } from "@/hooks/useQuoteLabourMinutes";
import { formatDuration } from "@/lib/durationOptions";
import { TimeInput24 } from "@/components/ui/time-input-24";
import AvailabilityPicker from "@/components/scheduling/AvailabilityPicker";
import { isValidPlan, stageOf, type PaymentPlan } from "@/lib/paymentPlans";
import { defaultModeFor, handoffModesFor, handoffStatusText, type HandoffMode, type HandoffStatus } from "@/lib/installHandoff";
import { isInstallJobCompleted } from "@/lib/quoteSettledActions";

interface Props {
  quoteId: string;
}

// Single-day end time; never wraps past midnight (the broken "2 days" option was removed 23 Oct 2026).
const addMinutesToTime = (time: string, minutes: number) => endTimeFor(time, minutes).end;

/**
 * Post-acceptance workspace for a sales quote.
 * Deposit invoice first, then a linked installation job on the Technical lane.
 * Same customer, same lead, same quote — never a second lead.
 */
const AcceptedWorkSection = ({ quoteId }: Props) => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();
  const { technicians } = useLaneStaff();
  const { confirmBooking, flushOverride, dialog: clashDialog } = useClashGuard();

  const { data: siteLoc } = useQuery({
    queryKey: ["accepted-work-site-loc", quoteId],
    enabled: !!quoteId,
    queryFn: async () => {
      const { data: q } = await supabase.from("quotes").select("lead_id, customer_id").eq("id", quoteId).maybeSingle();
      if (q?.lead_id) {
        const { data: l } = await supabase.from("leads").select("latitude, longitude").eq("id", q.lead_id).maybeSingle();
        if (l?.latitude != null) return { lat: Number(l.latitude), lng: Number(l.longitude) };
      }
      if (q?.customer_id) {
        const { data: c } = await supabase.from("customers").select("latitude, longitude").eq("id", q.customer_id).maybeSingle();
        if (c?.latitude != null) return { lat: Number(c.latitude), lng: Number(c.longitude) };
      }
      return null;
    },
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [duration, setDuration] = useState(DEFAULT_JOB_MINUTES);
  const durationTouched = useRef(false);
  // Quote labour hours beat the 3 h default (Johan, 23 Oct 2026).
  const { data: quoteMinutes } = useQuoteLabourMinutes(quoteId);
  useEffect(() => {
    if (!durationTouched.current && quoteMinutes) setDuration(quoteMinutes);
  }, [quoteMinutes]);
  const [techId, setTechId] = useState("");
  const [mode, setMode] = useState<HandoffMode>("pick");
  // Phase (b): whole working days (1 = same-day job). Clash -> admin "Book anyway" with a reason.
  const [days, setDays] = useState(1);
  const [overrideReason, setOverrideReason] = useState("");
  const { isAdmin } = useRole();

  // P3: server-side hand-off status (who may hand over, company default, offers in flight)
  const { data: handoff, refetch: refetchHandoff } = useQuery({
    queryKey: ["install-handoff-status", quoteId],
    enabled: !!quoteId,
    refetchInterval: (q: any) => ((q?.state?.data as HandoffStatus | null)?.pending ? 15000 : false),
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("install_handoff_status", { p_quote_id: quoteId });
      if (error) throw error;
      return (data ?? null) as HandoffStatus | null;
    },
  });
  const modes = handoffModesFor(handoff?.role);
  const openHandoff = (m?: HandoffMode) => {
    setMode(m && modes.includes(m) ? m : defaultModeFor(handoff?.role, handoff?.default_mode));
    setDialogOpen(true);
  };

  const { data: quote } = useQuery({
    queryKey: ["accepted-work-quote", quoteId],
    enabled: !!quoteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quotes")
        .select("id, quote_number, status, company_id, customer_id, lead_id, customer_name, sales_engineer_id, public_token, total, payment_plan, customers(email, phone, name)")
        .eq("id", quoteId)
        .maybeSingle();
      if (error) throw error;
      return data as any;
    },
  });

  const { data: invoice, isLoading: invoiceLoading } = useQuery({
    queryKey: ["accepted-work-invoice", quoteId],
    enabled: !!quoteId,
    queryFn: () => fetchQuoteInvoice(quoteId),
  });

  // Accounting step 1: progress-stage invoices for plans like 20/60/20 (final stage = balance on completion).
  const plan: PaymentPlan | null = isValidPlan(quote?.payment_plan) ? quote.payment_plan : null;
  const { data: stageInvoices = [] } = useQuery({
    queryKey: ["accepted-work-stage-invoices", quoteId],
    enabled: !!quoteId && !!plan && plan.stages.length >= 3,
    queryFn: async () => {
      const { data, error } = await supabase.from("invoices").select("id, invoice_number, status, grand_total, paid_date, notes")
        .eq("quote_id", quoteId).like("notes", "STAGE%").order("created_at");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const handleCreateStage = async () => {
    setBusy("stage");
    try {
      const { error } = await (supabase as any).rpc("create_stage_invoice_for_quote", { p_quote_id: quoteId });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["accepted-work-stage-invoices", quoteId] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast({ title: "Progress invoice created (draft)", description: "Nothing was sent to the client." });
    } catch (e: any) {
      toast({ title: "Could not create the progress invoice", description: e.message, variant: "destructive" });
    }
    setBusy(null);
  };

  const { data: installJob } = useQuery({
    queryKey: ["accepted-work-install-job", quoteId],
    enabled: !!quoteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("jobs")
        .select("id, title, status, scheduled_for, completed_at")
        .eq("quote_id", quoteId)
        .eq("job_type", "installation")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as any;
    },
  });
  const daysPlan = useDaysPlan(mode === "pick" ? techId || null : null, date, days, installJob?.id ?? null);
  const multiBlock = days > 1 ? multiDayBlocked(daysPlan.data ?? null, isAdmin, overrideReason) : null;

  const handleCreateDeposit = async () => {
    setBusy("deposit");
    try {
      await ensureDepositInvoiceForQuote(quoteId);
      await qc.invalidateQueries({ queryKey: ["accepted-work-invoice", quoteId] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast({ title: "Deposit invoice created ✅" });
    } catch (e: any) {
      toast({ title: "Could not create deposit invoice", description: e.message, variant: "destructive" });
    }
    setBusy(null);
  };

  const clientLink = quote?.public_token ? publicQuoteUrl(quote.public_token) : null;
  const customer = quote?.customers as { email?: string | null; phone?: string | null; name?: string | null } | null;

  const copyDepositLink = async () => {
    if (!clientLink) return;
    await navigator.clipboard.writeText(clientLink);
    toast({ title: "Deposit link copied" });
  };

  const depPct = depositPercentOf(invoice, Number(quote?.total) || null);
  const depLabel = depPct ? `${depPct}% deposit invoice` : "deposit invoice";

  const sendDepositWhatsApp = () => {
    if (!clientLink) return;
    const phone = (customer?.phone || "").replace(/\D/g, "").replace(/^0/, "27");
    const message = `Hi ${customer?.name || quote?.customer_name || "there"}, your ${depLabel} for quote ${quote?.quote_number || ""} is ready. View and pay securely here: ${clientLink}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  // Duplicate-send guard (17 Oct 2026): ref lock + server send record (kind "deposit").
  const depositSendingRef = useRef(false);
  const { confirm: confirmSend, dialog: confirmDialog } = useFlConfirm();
  const sendDepositEmail = async (confirmResend = false) => {
    if (!customer?.email || !clientLink) {
      toast({ title: "Client email unavailable", variant: "destructive" });
      return;
    }
    if (depositSendingRef.current) return;
    depositSendingRef.current = true;
    const sendId = crypto.randomUUID();
    setBusy("deposit-email");
    try {
      const { data, error } = await supabase.functions.invoke("send-quote-email", {
        body: {
          to: customer.email,
          subject: `Your ${depLabel} — ${quote?.quote_number || "quote"}`,
          quoteNumber: quote?.quote_number,
          quoteId,
          customerId: quote?.customer_id,
          clientName: customer.name || quote?.customer_name,
          totalAmount: Number(invoice?.grand_total) || Number(quote?.total) * 0.7 || 0,
          quoteUrl: clientLink,
          depositRequest: true,
          sendId,
          confirm_resend: confirmResend,
        },
      });
      let r = await readSendReply(data, error);
      if (r.kind === "unknown") {
        const row = await waitForSendResult(quoteId, sendId);
        r = row?.status === "sent" ? { kind: "ok", data: {} } : { kind: "failed", reason: row?.error || r.reason };
      }
      if (r.kind === "recent") {
        void confirmSend({ title: "Send again?", body: `This deposit request was just sent to ${r.sentTo} at ${sastTime(r.sentAt)}, send again?`, confirmLabel: "Send again", tone: "amber" })
          .then((ok) => { if (ok) void sendDepositEmail(true); });
        return;
      }
      if (r.kind === "in_progress") throw new Error(`Already sending to ${r.sentTo} (started ${sastTime(r.startedAt)}), please wait`);
      if (r.kind === "not_configured") throw new Error("EMAIL_NOT_CONFIGURED");
      if (r.kind === "skipped" || r.kind === "failed") throw new Error(r.reason);
      toast({ title: "Deposit request emailed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Deposit email failed";
      toast({
        title: message.includes("EMAIL_NOT_CONFIGURED") ? "Email not configured" : "Email failed",
        description: message.includes("EMAIL_NOT_CONFIGURED") ? "Use WhatsApp or Copy link instead." : message,
        variant: "destructive",
      });
    } finally {
      depositSendingRef.current = false;
      setBusy(null);
    }
  };

  const handlePassToInstall = async () => {
    if (!quote || !invoice?.id) return;
    if (!date) return; // Date is required — never submit without it
    const pick = mode === "pick";
    if (pick && !techId) {
      toast({ title: "Pick a technician", description: "Or choose Offer to my technicians.", variant: "destructive" });
      return;
    }
    const multi = days > 1;
    const force = multi && isAdmin && overrideReason.trim().length >= 3;
    if (multi && pick && multiBlock) {
      toast({ title: "Can't book these days", description: multiBlock, variant: "destructive" });
      return;
    }
    if (pick && !multi) {
      const ok = await confirmBooking({
        profileId: techId, date, start: startTime || "08:00", end: addMinutesToTime(startTime || "08:00", duration),
        excludeJobId: installJob?.id ?? null,
        entity: installJob?.id ? { type: "job", id: installJob.id } : quote.lead_id ? { type: "lead", id: quote.lead_id } : { type: "job", id: "" },
      });
      if (!ok) return;
    }
    setBusy("install");
    try {
      // One controlled server-side step: job (idempotent per quote), calendar row, then the tech or the offers.
      const { data, error } = await (supabase as any).rpc("hand_to_technician", {
        p_quote_id: quote.id,
        p_date: date,
        p_start: startTime || "08:00",
        p_minutes: duration,
        p_mode: mode,
        p_tech_id: pick ? techId : null,
        ...(multi ? { p_days: days, p_force: force, p_reason: force ? overrideReason.trim() : null } : {}),
      });
      if (error) throw error;
      const res = data as { ok: boolean; job_id?: string; message?: string; offered?: number; clash?: boolean };
      if (res?.job_id && pick) void flushOverride({ type: "job", id: res.job_id });
      await qc.invalidateQueries({ queryKey: ["accepted-work-install-job", quoteId] });
      await refetchHandoff();
      qc.invalidateQueries({ queryKey: ["jobs"] });
      qc.invalidateQueries({ queryKey: ["dispatch-schedules"] });
      qc.invalidateQueries({ queryKey: ["my-visits"] });
      if (!res?.ok) {
        toast({ title: "Not handed over", description: res?.message, variant: "destructive" });
      } else if (!pick && !res.offered) {
        toast({ title: "No technician is free then", description: res.message });
        if (modes.includes("pick")) { setMode("pick"); setBusy(null); return; } // office: switch to Pick
        setDialogOpen(false);
      } else {
        setDialogOpen(false);
        toast({ title: pick ? "Passed to Technical ✅" : "Offered to technicians", description: res.message });
      }
    } catch (e: any) {
      toast({ title: "Handover failed", description: e.message, variant: "destructive" });
    }
    setBusy(null);
  };

  if (!quote || String(quote.status || "").toLowerCase() !== "accepted") return null;

  const hasDeposit = !!invoice?.id;
  // Payment can land later — Pass only requires the invoice ROW to exist.
  // Unpaid/draft still allows Pass, with an amber warning.
  // Same allocation math as the chip — status/paid_date never clear a deposit.
  const depositCleared = isDepositCleared(invoice);
  const paidInFull = isInvoicePaidInFull(invoice);
  const jobDone = isInstallJobCompleted(installJob);
  const showDepositDueWarning = hasDeposit && !depositCleared;

  return (
    <section className="rounded-lg border border-border bg-card p-4 print:hidden">
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
        <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Accepted work
      </h2>

      {/* Step 1 — deposit invoice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2.5">
        <div className="flex items-center gap-2 text-sm">
          <ReceiptText className="h-4 w-4 text-muted-foreground" />
          {invoiceLoading ? (
            <span className="text-muted-foreground">Checking deposit invoice…</span>
          ) : hasDeposit ? (
            <span>
              {paidInFull ? "Invoice" : "Deposit invoice"} <span className="font-semibold">{invoice?.invoice_number}</span>{" "}
              {paidInFull ? (
                <Badge
                  data-testid="invoice-paid-in-full"
                  className="ml-1 align-middle rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 leading-5 border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                >
                  Paid in full
                </Badge>
              ) : (
                <DepositPaymentChip invoice={invoice} accepted className="ml-1 align-middle" />
              )}
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              No deposit invoice yet — create it first. <DepositPaymentChip invoice={null} accepted />
            </span>
          )}
        </div>
        {hasDeposit ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {!paidInFull && (
              <>
                <Button variant="outline" size="icon" onClick={() => void sendDepositEmail()} disabled={!clientLink || !customer?.email || busy === "deposit-email"} title="Email deposit request">
                  {busy === "deposit-email" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                </Button>
                <Button variant="outline" size="icon" onClick={sendDepositWhatsApp} disabled={!clientLink} title="WhatsApp deposit request">
                  <MessageCircle className="h-3.5 w-3.5" />
                </Button>
                <Button variant="outline" size="icon" onClick={copyDepositLink} disabled={!clientLink} title="Copy deposit link">
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => navigate(`/admin/invoices?highlight=${invoice?.id}`)}>
              View invoice <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="brand" onClick={handleCreateDeposit} disabled={busy === "deposit"}>
            {busy === "deposit" && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            Create deposit invoice
          </Button>
        )}
      </div>

      {/* Accounting step 1 — progress stages (e.g. the 60% of 20/60/20) */}
      {plan && plan.stages.length >= 3 && plan.stages.slice(1, -1).map((st, i) => {
        const k = i + 2;
        const inv = stageInvoices.find((x) => stageOf(x.notes) === k);
        const ready = hasDeposit && stageInvoices.filter((x) => (stageOf(x.notes) ?? 0) < k).length === k - 2;
        return (
          <div key={k} data-testid="stage-row" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2.5">
            <div className="flex items-center gap-2 text-sm">
              <ReceiptText className="h-4 w-4 text-muted-foreground" />
              {inv ? (
                <span>{st.label || "Progress payment"} ({st.pct}%) invoice <span className="font-semibold">{inv.invoice_number}</span>{" "}
                  <Badge variant="secondary" className="ml-1 align-middle">{inv.status === "partially_paid" ? "part paid" : inv.status}</Badge></span>
              ) : (
                <span className="text-muted-foreground">Stage {k} of {plan.stages.length}: {st.label || "Progress payment"} ({st.pct}%) not invoiced yet.</span>
              )}
            </div>
            {inv ? (
              <Button variant="outline" size="sm" onClick={() => navigate(`/admin/invoices?highlight=${inv.id}`)}>
                View invoice <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={handleCreateStage} disabled={!ready || busy === "stage"} title={ready ? "Creates a draft invoice; nothing is sent" : "Create the deposit invoice first"}>
                {busy === "stage" && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                Create {st.pct}% invoice
              </Button>
            )}
          </div>
        );
      })}

      {/* Step 2 — pass to technical */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2.5">
        <div className="flex items-center gap-2 text-sm">
          <HardHat className="h-4 w-4 text-muted-foreground" />
          {installJob ? (
            <span>
              Installation job created
              {installJob.scheduled_for
                ? ` — ${format(new Date(installJob.scheduled_for), "d MMM yyyy HH:mm")}`
                : " — not scheduled"}
              <Badge variant="secondary" className="ml-2 align-middle">{installJob.status}</Badge>
              {handoffStatusText(handoff) && (
                <span className="mt-0.5 block text-xs text-muted-foreground" data-testid="handoff-status">{handoffStatusText(handoff)}</span>
              )}
            </span>
          ) : paidInFull ? (
            <span className="text-muted-foreground" data-testid="settled-no-install-job">Paid in full — no installation job recorded</span>
          ) : (
            <span className="text-muted-foreground">Hand the job over to the installation team.</span>
          )}
        </div>
        {installJob ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {handoff && !jobDone && !handoff.technician && !handoff.pending && (modes.includes("pick") || !handoff.unclaimed) && (
              <Button size="sm" variant="brand" onClick={() => openHandoff(handoff.unclaimed ? "pick" : undefined)} data-testid="handoff-again">
                {modes.includes("pick") ? "Pick technician" : "Offer again"}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => navigate(`/admin/jobs/${installJob.id}`)}>
              Open job <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>
          </div>
        ) : paidInFull ? null : (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button size="sm" variant={hasDeposit ? "brand" : "outline"} disabled={!hasDeposit || !handoff} onClick={() => openHandoff()} data-testid="handoff-open">
                    Pass to Technical / Installation
                  </Button>
                </span>
              </TooltipTrigger>
              {!hasDeposit && (
                <TooltipContent>
                  Deposit invoice required first — payment can come later
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pass to Technical / Installation</DialogTitle>
            <DialogDescription>
              Creates linked installation job on this lead. Sales stays on the commercial thread.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {showDepositDueWarning && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                Deposit still due — install can proceed
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>
                  Date <span className="text-destructive">*</span>
                </Label>
                <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
                {!date && (
                  <p className="text-xs text-muted-foreground">Choose a date to enable Confirm.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Start time</Label>
                <TimeInput24 value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              </div>
            </div>

            <MultiDayPicker days={days} onDaysChange={setDays} techId={mode === "pick" ? techId || null : null} date={date}
              jobId={installJob?.id ?? null} isAdmin={isAdmin} offer={mode === "offer"} reason={overrideReason} onReasonChange={setOverrideReason} />
            {days === 1 && (
              <DurationPicker
                value={duration}
                onChange={(m) => { durationTouched.current = true; setDuration(m); }}
                startTime={startTime || null}
                hint={durationTouched.current ? null : quoteMinutes ? `From quote labour (${formatDuration(quoteMinutes)})` : "Default 3 h"}
              />
            )}

            {modes.length > 1 ? (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Hand-off" data-testid="handoff-modes">
                {modes.map((m) => (
                  <Button key={m} type="button" role="radio" aria-checked={mode === m} variant={mode === m ? "brand" : "outline"}
                    className="h-auto min-h-11 whitespace-normal py-2 text-xs" onClick={() => setMode(m)} data-testid={`handoff-mode-${m}`}>
                    {m === "pick" ? "Pick technician" : "Offer to my technicians (first to accept, 15 min)"}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="handoff-offer-only">
                Your technicians get an offer in the app; the first to accept within 15 minutes gets the job. If nobody takes it, the office picks one.
              </p>
            )}

            {mode === "pick" ? (
              <div className="space-y-1.5">
                <Label>Technician</Label>
                <Select value={techId || undefined} onValueChange={setTechId}>
                  <SelectTrigger><SelectValue placeholder="Choose a technician" /></SelectTrigger>
                  <SelectContent>
                    {technicians.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  The technician also gets a calendar slot under Technical on dispatch.
                </p>
                {date && days === 1 && (
                  <AvailabilityPicker lane="service" date={date} startTime={startTime} minutes={duration}
                    lat={siteLoc?.lat} lng={siteLoc?.lng} excludeJobId={installJob?.id ?? null} selectedId={techId}
                    onSelect={(id, d, t) => { setTechId(id); if (d) setDate(d); if (t) setStartTime(t); }} />
                )}
              </div>
            ) : modes.length > 1 ? (
              <p className="text-xs text-muted-foreground">
                Offered in the app only (no WhatsApp). Techs who are busy then are skipped. Nobody in 15 min: one more round, then you're asked to pick.
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button
              variant="brand"
              onClick={handlePassToInstall}
              disabled={busy === "install" || !hasDeposit || !date || (mode === "pick" && !techId) || (mode === "pick" && days > 1 && !!multiBlock)}
              data-testid="handoff-confirm"
            >
              {busy === "install" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "pick" ? "Create installation job" : "Offer to technicians"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {clashDialog}
      {confirmDialog}
    </section>
  );
};

export default AcceptedWorkSection;
