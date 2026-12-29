import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/sonner";
import { AlertTriangle, CalendarClock, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { type BalanceInfo, finalPaymentLine, expectedFinal, installStage, laterPaidAmount, retentionHeld, fmtDay, fmtDayTime, rand, toLocalInput, fromLocalInput } from "@/lib/balanceDue";
import { PaymentReminderDialog } from "@/components/invoicing/PaymentReminderDialog";
import SendReminderDialog from "@/components/invoicing/SendReminderDialog";
import { useInvoiceHouseLabel } from "@/hooks/useInvoiceHouse";
import { shortDueLabel } from "@/lib/invoiceDue";
import { useInvoiceReminderState } from "@/hooks/useInvoiceReminderState";
import { ExpectedDateTap } from "@/components/invoicing/ExpectedDateTap";
import { remainingIsRetention, shownDepositDate, shownFinalDate, shownRetentionDate } from "@/lib/expectedDateEdit";
import { retentionAttention } from "@/lib/retentionAttention";
import { SiteProgressBlock } from "@/components/projects/SiteProgressBlock";
import { deriveSiteProgress, visibleSteps } from "@/lib/siteProgress";
import { buildPaymentLines, correctRetentionExpectedYear, fmtDayYear, johannesburgToday, type PaymentLine, type PaymentRecord } from "@/lib/projectPaymentLines";

const LINE_TONE = {
  green: "text-emerald-700 dark:text-emerald-300",
  orange: "text-[#C2410C] dark:text-[#FDBA74]",
  red: "text-[#B91C1C] dark:text-[#F87171]",
} as const;

export function useBalanceInfo(invoiceId?: string | null) {
  return useQuery({
    queryKey: ["invoice-balance", invoiceId], enabled: !!invoiceId,
    queryFn: async () => { const { data, error } = await (supabase as any).rpc("invoice_balance_info", { p_invoice: invoiceId }); if (error) throw error; return data as BalanceInfo | null; },
  });
}

type BalanceExtras = {
  due_date: string | null;
  due_date_source: string | null;
  expected_deposit_date?: string | null;
  expected_final_date?: string | null;
  expected_retention_date?: string | null;
  issue_date?: string | null;
  notes?: string | null;
  payments?: PaymentRecord[];
  project_house?: { id?: string; company_id?: string | null; steps?: { id?: string; step_key: string; label?: string | null; done: boolean; done_at?: string | null }[] } | null;
};

/** Read-only extras the balance RPC does not return: expected dates, the issue date, payment dates, and house step ticks. */
function useBalanceExtras(invoiceId?: string | null) {
  return useQuery({
    queryKey: ["invoice-balance-extras", invoiceId], enabled: !!invoiceId,
    queryFn: async () => {
      const cols = "due_date, due_date_source, expected_deposit_date, expected_final_date, issue_date, notes, project_house:project_houses(id, company_id, steps:project_house_steps(id, step_key, label, done, done_at))";
      let { data, error } = await (supabase as any).from("invoices").select(`${cols}, expected_retention_date`).eq("id", invoiceId).maybeSingle();
      if (error && /expected_retention_date/i.test(`${error.message || ""} ${error.details || ""}`)) {
        ({ data } = await (supabase as any).from("invoices").select(cols).eq("id", invoiceId).maybeSingle());
      }
      const extras = (data ?? null) as BalanceExtras | null;
      if (!extras) return null;
      const pay = await (supabase as any).from("payments").select("amount, payment_date, created_at, status").eq("invoice_id", invoiceId).order("payment_date", { ascending: true });
      extras.payments = pay.error ? [] : ((pay.data || []) as PaymentRecord[]);
      return extras;
    },
  });
}

function lineText(line: PaymentLine): string {
  const amount = rand(line.amount);
  if (line.tone === "green") {
    return line.date ? `${line.label} ${amount} paid ${fmtDayYear(line.date)}` : `${line.label} ${amount} paid`;
  }
  if (line.dateKind === "expected" && line.date) {
    const word = line.tone === "red" ? "overdue" : "expected";
    return `${line.label} ${amount} ${word} ${fmtDayYear(line.date)}`;
  }
  return `${line.label} ${amount} outstanding`;
}

/** Installation · Deposit · Balance · Final payment, on every client view (Johan 31 Oct 09:56). Edits are logged server-side. */
export function BalanceDueBlock({ invoiceId, compact, className, onRecordPayment, ownerStrip, previewDates }: { invoiceId: string; compact?: boolean; className?: string; onRecordPayment?: () => void; /** Bold orange owing strip on top (invoice detail, Johan 2 Nov 18:13). */ ownerStrip?: boolean; /** Harness only. Date taps stay on screen and do not write. */ previewDates?: boolean }) {
  const qc = useQueryClient();
  const { data: b } = useBalanceInfo(invoiceId);
  const house = useInvoiceHouseLabel(invoiceId);
  const { data: extras } = useBalanceExtras(invoiceId);
  const reminderState = useInvoiceReminderState(invoiceId, b?.balance ?? null);
  useEffect(() => {
    const onSaved = () => { qc.invalidateQueries({ queryKey: ["invoice-balance-extras"] }); qc.invalidateQueries({ queryKey: ["invoice-balance"] }); };
    window.addEventListener("site-progress-saved", onSaved);
    return () => window.removeEventListener("site-progress-saved", onSaved);
  }, [qc]);
  const [edit, setEdit] = useState<"install" | "due" | null>(null);
  const [val, setVal] = useState(""); const [busy, setBusy] = useState(false); const [preview, setPreview] = useState(false); const [remind, setRemind] = useState(false);
  if (!b) return null;
  const st = (b.status || "").toLowerCase();
  if (st === "draft" && !b.is_balance) return null;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["invoice-balance"] }); qc.invalidateQueries({ queryKey: ["invoice-balance-extras"] }); qc.invalidateQueries({ queryKey: ["invoice-due"] }); qc.invalidateQueries({ queryKey: ["payment-followups"] }); qc.invalidateQueries({ queryKey: ["invoice-reminder-state"] }); };
  const expected = expectedFinal(b, extras);
  const retentionOpen = remainingIsRetention(b.paid_total, Number(b.total) || 0, b.balance) || retentionHeld(b, extras?.notes);
  const storedRetention = retentionOpen ? (shownRetentionDate(extras) || expected) : null;
  const retentionWhen = retentionOpen ? correctRetentionExpectedYear(storedRetention, extras?.issue_date || null) : null;
  const depositWhen = shownDepositDate(extras);
  const laterPaid = laterPaidAmount(b);
  const retention = retentionHeld(b, extras?.notes);
  const houseLinked = !!extras?.project_house?.id;
  const site = houseLinked ? deriveSiteProgress({
    steps: extras?.project_house?.steps, total: b.total, paid: b.paid_total, balance: b.balance,
    jobDone: b.job_done, installAt: b.install_at, status: b.status,
  }) : null;
  const stage = installStage(b, visibleSteps(extras?.project_house?.steps), extras?.notes);
  const stageWhen = stage?.key === "installed"
    ? (retentionWhen || extras?.expected_final_date || expected || (!b.waiting && b.due) || null)
    : stage?.key === "due" ? (extras?.expected_deposit_date || null) : null;
  const stageText = stage ? (stageWhen ? `${stage.label} · expected ${fmtDay(stageWhen)}` : stage.label) : "";
  const canRemindBase = b.balance > 0.005 && !!(b.due || b.job_done);
  const closed = ["void", "cancelled", "paid"].includes(st) || b.balance <= 0.005;
  const today = johannesburgToday();
  const attention = retentionAttention({
    status: b.status,
    paid: Number(b.paid_total) || 0,
    total: Number(b.total) || 0,
    balance: Number(b.balance) || 0,
    depositAmount: b.deposit_amount,
    notes: extras?.notes,
    retentionDate: retentionWhen,
    today,
    unpaidAfterCompletion: !!b.reminder_due,
  });
  const canRemind = !closed && (attention.retentionOnly ? attention.canRemind : canRemindBase && reminderState.data?.due === true);
  const calmReminder = !closed && attention.held
    ? attention.note
    : !closed && canRemindBase && reminderState.data && !reminderState.data.due ? reminderState.data.calmLabel : null;
  const dueForOverdue = retentionOpen && retentionWhen ? retentionWhen : b.due;
  const overdue = !closed && (attention.retentionOnly ? attention.overdue : !!dueForOverdue && dueForOverdue < today);
  const finalExpected = shownFinalDate(extras) || expected || (b.due && !b.waiting ? b.due : null);
  const lines = buildPaymentLines({
    depositAmount: Number(b.deposit_amount) || 0,
    depositPaid: Number(b.deposit_paid) || 0,
    depositPaidAt: b.deposit_paid_at,
    paidTotal: Number(b.paid_total) || 0,
    balance: Number(b.balance) || 0,
    total: Number(b.total) || 0,
    status: b.status,
    depositExpected: depositWhen,
    finalExpected,
    retentionExpected: retentionWhen,
    retentionOpen,
    payments: extras?.payments,
    laterPaidFallback: laterPaid,
    today,
  });
  const save = async (override?: string) => {
    const v = override ?? val;
    setBusy(true);
    const r = edit === "install"
      ? await (supabase as any).rpc("set_job_install_date", { p_job: b.job_id, p_at: fromLocalInput(v), p_reason: "Balance block" })
      : await (supabase as any).rpc("set_invoice_due_date", { p_invoice: b.invoice_id, p_due: v || null, p_reason: v ? "Expected final payment (balance block)" : "Back to due on completion" });
    setBusy(false);
    if (r.error) return toast.error(r.error.message);
    toast.success("Saved and logged"); setEdit(null); refresh();
  };
  const editBtn = (k: "install" | "due", v: string) => (
    <button type="button" aria-label={k === "install" ? "Change installation date" : "Change final payment date"} onClick={() => { setEdit(k); setVal(v); }}
      className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-[#157098] hover:bg-[#E8F6FE] dark:text-sky-300"><Pencil className="h-3.5 w-3.5" /></button>);
  return (
    <>
    {ownerStrip && !closed && (
      <div data-testid="invoice-owing-strip" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#F97316] bg-[#FFF7ED] p-3 dark:bg-[#F97316]/10">
        <p className="min-w-0 text-lg font-bold leading-tight text-[#F97316] sm:text-xl">{attention.retentionOnly && attention.note ? attention.note : <>{rand(b.balance)} {retention ? "retention held" : "outstanding"}{overdue ? ` · ${rand(b.balance)} overdue` : b.due ? "" : (retentionWhen || expected) ? "" : " · due on completion"}</>}
          {!overdue && !b.due && (retentionWhen || expected) && b.is_admin && (
            <span className="mt-1 block text-base font-semibold">
              <ExpectedDateTap invoiceId={b.invoice_id} part={retentionOpen ? "retention" : "final"} date={retentionWhen || expected} label={retentionOpen ? "Retention expected" : "Expected"} preview={previewDates} onSaved={refresh} />
            </span>
          )}
          {!overdue && !b.due && (retentionWhen || expected) && !b.is_admin ? ` · expected ${fmtDay(retentionWhen || expected)}` : ""}
        </p>
        <div className="flex gap-2">
          {onRecordPayment && <button type="button" data-testid="strip-add-payment" onClick={onRecordPayment} className="min-h-11 rounded-xl bg-[#F97316] px-4 text-sm font-semibold text-white hover:bg-[#EA580C]">+ Add payment</button>}
          {canRemind && <button type="button" data-testid="strip-send-reminder" onClick={() => setRemind(true)} className="min-h-11 rounded-xl border border-[#F97316] bg-white px-4 text-sm font-semibold text-[#C2410C] hover:bg-[#FFEDD5] dark:bg-transparent dark:hover:bg-orange-500/15">Send reminder</button>}
        </div>
      </div>)}
    <div data-testid="balance-due-block" data-stage={stage?.key} className={cn("rounded-2xl border border-[#BFE3F8] bg-[#F3FAFE] p-3 dark:border-white/10 dark:bg-[linear-gradient(180deg,#121A2A_0%,#0B111C_100%)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,.08)]", stage && cn("border-l-4", stage.edge), className)}>
      {!compact && <div className="mb-2 flex items-center gap-2 text-caption font-semibold text-[#157098] dark:text-sky-300"><CalendarClock className="h-4 w-4" />{house && <><span data-testid="balance-house" className="font-bold text-foreground">{house}</span> · </>}Payment &amp; installation · {b.invoice_number}</div>}
      {stage && !site && <div className="mb-2"><span data-testid="install-stage-tag" className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", stage.chip)}>{stageText}</span></div>}
      {site && (stage || site.doneCount > 0) && <div className="mb-2"><span data-testid="install-stage-tag" data-site-badge={site.badge} className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", site.tone === "done" ? "bg-emerald-600 text-white" : site.tone === "active" ? "bg-[#29A9E1] text-white" : (stage?.chip || "bg-slate-400 text-white"))}>{site.badge}</span></div>}
      <div className="rounded-xl border border-black/5 bg-white/80 px-3 py-2 dark:border-white/10 dark:bg-[#080D16]/80" data-testid="payment-summary">
        {site ? (
          <SiteProgressBlock
            className="mb-2"
            houseId={extras?.project_house?.id}
            companyId={extras?.project_house?.company_id}
            steps={extras?.project_house?.steps}
            total={b.total} paid={b.paid_total} balance={b.balance} jobDone={b.job_done} installAt={b.install_at} status={b.status}
            preview={previewDates}
            onBookSlot={() => { if (b.can_edit_install && b.job_id && !b.job_done) { setEdit("install"); setVal(toLocalInput(b.install_at)); } else window.location.assign("/admin/schedule"); }}
          />
        ) : (
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">Installation</span>
          <span className="text-right font-semibold text-foreground">{b.job_done ? `Completed ${fmtDay(b.job_done)}` : b.install_at ? fmtDayTime(b.install_at) : "Not booked"}
            {b.can_edit_install && b.job_id && !b.job_done && editBtn("install", toLocalInput(b.install_at))}</span>
        </div>
        )}
        <ul className="mt-2 space-y-1.5" data-testid="payment-lines">
          {lines.map((line) => (
            <li key={line.key} data-testid={`payment-line-${line.kind}`} data-tone={line.tone} className={cn("flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm font-semibold", LINE_TONE[line.tone])}>
              <span className="min-w-0">{line.editPart && b.is_admin && line.tone !== "green" ? `${line.label} ${rand(line.amount)}` : lineText(line)}</span>
              {line.editPart && b.is_admin && line.tone !== "green" && (
                <ExpectedDateTap
                  invoiceId={b.invoice_id}
                  part={line.editPart}
                  date={line.date}
                  label={line.editPart === "deposit" ? "Deposit expected" : line.editPart === "retention" ? "Retention expected" : "Final expected"}
                  toneClass={LINE_TONE[line.tone]}
                  preview={previewDates}
                  onSaved={refresh}
                />
              )}
            </li>
          ))}
        </ul>
        {onRecordPayment && !closed && b.balance > 0.005 && (
          <button type="button" data-testid="balance-add-payment" onClick={onRecordPayment}
            className="mt-2 min-h-11 w-full rounded-xl bg-[#F7941D] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#e08310]">+ Add payment</button>)}
        {calmReminder && <p data-testid="balance-reminder-calm" className="mt-1.5 text-xs text-muted-foreground">{calmReminder}</p>}
        {canRemind && (
          <button type="button" data-testid="balance-send-reminder" onClick={() => setRemind(true)}
            className="mt-1.5 min-h-11 w-full rounded-xl border border-[#29A9E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#157098] hover:bg-[#E8F6FE] dark:bg-transparent">Send reminder</button>)}
      </div>
      {edit && (
        <div data-testid="balance-edit-row" className="mt-2 space-y-2 rounded-xl border bg-white p-3 text-sm dark:bg-[#0F1B2A]">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">{edit === "install" ? "New installation date and time" : "New final payment date"}</span>
            <input type={edit === "install" ? "datetime-local" : "date"} value={val} onChange={(e) => setVal(e.target.value)} aria-label="New date"
              className="block min-h-11 w-full appearance-none rounded-lg border bg-white px-3 py-2 text-base" />
            {!val && <span className="mt-1 block text-xs text-muted-foreground">{edit === "due" ? "No date set: due on completion. Tap above to pick one." : "Tap above to pick a date."}</span>}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy || (edit === "install" && !val)} onClick={() => save()} className="min-h-10 rounded-xl bg-[#136386] px-4 py-1.5 font-semibold text-white disabled:opacity-50">Save</button>
            <button onClick={() => setEdit(null)} className="min-h-10 rounded-xl border bg-white px-4 py-1.5">Cancel</button>
            {edit === "due" && b.due_manual && <button disabled={busy} onClick={() => save("")} className="min-h-10 rounded-xl border bg-white px-3 py-1.5">Back to on completion</button>}
            {edit === "due" && onRecordPayment && !closed && b.balance > 0.005 && <button type="button" data-testid="edit-row-add-payment" onClick={() => { setEdit(null); onRecordPayment(); }} className="ml-auto min-h-10 rounded-xl bg-[#F7941D] px-4 py-1.5 font-semibold text-white hover:bg-[#e08310]">+ Add payment</button>}
          </div>
          <p className="text-xs text-muted-foreground">Change is logged.</p>
        </div>)}
      {attention.overdue && !closed && canRemind && (
        <div data-testid="reminder-alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#F5C2C3] bg-[#FDECEC] px-3 py-2 text-sm text-[#8A1F23] dark:border-red-400/40 dark:bg-red-500/15 dark:text-red-100">
          <AlertTriangle className="h-4 w-4" />{attention.note || "Retention overdue"}.
          <span className="w-full text-xs sm:ml-auto sm:w-auto">Send a friendly reminder now.</span>
          <button type="button" data-testid="reminder-send-now" onClick={() => setRemind(true)} className="min-h-11 rounded-xl bg-[#136386] px-3 py-1.5 font-semibold text-white">Send reminder now</button>
        </div>)}
      {attention.showUnpaidAfterCompletion && b.reminder_due && !closed && canRemind && (
        <div data-testid="reminder-alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#F5C2C3] bg-[#FDECEC] px-3 py-2 text-sm text-[#8A1F23] dark:border-red-400/40 dark:bg-red-500/15 dark:text-red-100">
          <AlertTriangle className="h-4 w-4" />Still unpaid {b.days ?? 2} days after completion.
          <span className="w-full text-xs sm:ml-auto sm:w-auto">Send a friendly reminder now.</span>
          <button type="button" data-testid="reminder-send-now" onClick={() => setRemind(true)} className="min-h-11 rounded-xl bg-[#136386] px-3 py-1.5 font-semibold text-white">Send reminder now</button>
        </div>)}
      <SendReminderDialog open={remind} onOpenChange={setRemind} initialId={b.invoice_id} invoices={[{ id: b.invoice_id, invoice_number: b.invoice_number, grand_total: Number(b.total) || 0, amount_due: b.balance }]} onDone={refresh} />
      <PaymentReminderDialog followupId={b.followup_id} open={preview} onOpenChange={setPreview} onSent={refresh} />
    </div>
    </>
  );
}
export default BalanceDueBlock;

/** Job view: the balance invoice linked by invoice_id or by quote. */
export function BalanceDueBlockForJob({ job, className }: { job: { id: string; invoice_id?: string | null; quote_id?: string | null }; className?: string }) {
  const { data: invId } = useQuery({
    queryKey: ["job-balance-invoice", job.id, job.invoice_id, job.quote_id],
    queryFn: async () => {
      if (job.invoice_id) return job.invoice_id;
      if (!job.quote_id) return null;
      const { data } = await (supabase as any).from("invoices").select("id, status, deposit_amount").eq("quote_id", job.quote_id).not("status", "in", "(void,cancelled)").order("created_at", { ascending: false }).limit(1);
      return data?.[0]?.id ?? null;
    },
  });
  return invId ? <BalanceDueBlock invoiceId={invId} className={className} /> : null;
}
