import { useLivePreviewPref, useIsWideScreen } from "@/hooks/useLivePreviewPref";
import { usePdfBasket } from "@/lib/pdfBasketStore";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { returnToFromSearch, withReturnTo } from "@/lib/returnTo";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic } from "lucide-react";
import { openMandyQuoteMode } from "@/lib/mandy/registry";
import QuoteSettingsPanel from "@/components/quoting/QuoteSettingsPanel";
import ClientNoteBox from "@/components/quoting/ClientNoteBox";
import QuoteDocumentsBox from "@/components/quoting/QuoteDocumentsBox";
import QuoteDrawingsBox from "@/components/quoting/QuoteDrawingsBox";
import { ArrowLeft, Pencil, FileCheck2, Send, Download, Printer, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useRegisterAssistantContext } from "@/hooks/useAssistantContextTracker";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { convertQuoteToInvoice, buildQuoteLineItems } from "@/lib/convertQuoteToInvoice";
import { generateDocumentPdf } from "@/lib/documentPdf";
import { loadQuoteBrochuresForPdf } from "@/lib/quoteBrochuresForPdf";
import ClientQuotePdfRoot, { waitForClientPdfRoot } from "@/components/quoting/ClientQuotePdfRoot";
import { ensureQuoteReadyToSend } from "@/lib/quoteSend";
import { MarkSentManuallyButton, SentManuallyBadge } from "@/components/documents/MarkSentManually";
import SendQuoteDialog from "@/components/quoting/SendQuoteDialog";
import QuoteEmailSendBadge from "@/components/quoting/QuoteEmailSendBadge";
import QuoteOptionChip from "@/components/quoting/QuoteOptionChip";
import EstimateBuilder from "@/components/quoting/EstimateBuilder";
import VoiceQuoteStrip from "@/components/quoting/VoiceQuoteStrip";
import MandyQuoteActions from "@/components/mandy/MandyQuoteActions";
import StatusPill from "@/components/shared/StatusPill";
import RowMenu from "@/components/shared/RowMenu";
import { useQuoteDeleteArchive, ArchivedQuoteBanner } from "@/components/quoting/QuoteDeleteArchive";
import { useQuoteStaffActions } from "@/components/quoting/useQuoteStaffActions";
import QuoteAcceptedLock from "@/components/quoting/QuoteAcceptedLock";
import { useQuoteLock, isQuoteReadOnly } from "@/hooks/useQuoteLock";
import { lockHeadline } from "@/components/quoting/QuoteAcceptedLock";
import { useCompanyWritable } from "@/hooks/useCompanyWritable";
import { quotePreviewChoices } from "@/lib/documentPreviewChoices";
import DocumentChoiceDialog from "@/components/documents/DocumentChoiceDialog";

import AcceptedWorkSection from "@/components/quoting/AcceptedWorkSection";
import PaymentPlanPicker from "@/components/quoting/PaymentPlanPicker";
import QuoteUnitCardsToggle from "@/components/quoting/QuoteUnitCardsToggle";
import DepositPaymentChip from "@/components/shared/DepositPaymentChip";
import { fetchQuoteInvoice } from "@/lib/depositInvoice";
import { quoteShowsProminentFullBuilder } from "@/lib/quoteSettledActions";
import QuoteActionBar from "@/components/quoting/QuoteActionBar";
import { useQuoteDocumentActions } from "@/hooks/useQuoteDocumentActions";
import { QuoteProvider, usePendingQuoteWrites, useQuoteLoadBlocked, waitForQuoteWrites } from "@/contexts/QuoteContext";
import { missingLabourFor, normalizeLabourMode } from "@/lib/areaLabour";
import { blockR0Quote } from "@/lib/zeroPriceGuard";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";


/**
 * Read-only, client-facing estimate document view.
 * This is the default target when opening an estimate; the Quote Builder is
 * reached from the "Edit" action here.
 */
const AdminEstimateDetailPage = () => {
  const { id = "" } = useParams();
  const [pdfBasket] = usePdfBasket(id || null);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const [livePreviewOpen] = useLivePreviewPref(user?.id ?? null);
  const livePreviewWide = useIsWideScreen() && livePreviewOpen;
  const qc = useQueryClient();
  const { settings } = useCompanySettings();
  const [busy, setBusy] = useState<string | null>(null);
  const docActions = useQuoteDocumentActions(id);
  const { checkLabour, handlePdf } = docActions;
  const staffActions = useQuoteStaffActions(undefined, checkLabour);
  const deleteArchive = useQuoteDeleteArchive({ onDeleted: () => navigate("/admin/quotes") });
  const pendingWrites = usePendingQuoteWrites();
  const loadBlocked = useQuoteLoadBlocked(id);
  // 0029: accepted = read-only for reps/techs; invoiced = read-only for everyone (server-enforced).
  const { lock, refresh: refreshLock } = useQuoteLock(id);
  const focusEditor = useRef<() => void>(() => {});
  const [choiceOpen, setChoiceOpen] = useState(false);
  const inertIf = (on: boolean) => ({ inert: on ? "" : undefined } as Record<string, unknown>);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (pendingWrites <= 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [pendingWrites]);
  const goBack = async () => {
    setLeaving(true);
    const done = await waitForQuoteWrites(5000);
    setLeaving(false);
    if (!done && !window.confirm("Changes are still saving. Leave anyway?")) return;
    navigate(returnToFromSearch(window.location.search) ?? "/admin/quotes");
  };

  const { data: quote, isLoading } = useQuery({
    queryKey: ["quote-document", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quotes")
        .select("*, customers(name, company_name, address, email, phone, vat_number)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as any;
    },
    enabled: !!id,
  });
  const companyWrite = useCompanyWritable((quote as { company_id?: string | null } | null | undefined)?.company_id ?? null);
  const readOnly = isQuoteReadOnly(lock) || companyWrite.blocked;
  const canEditQuote = !readOnly && companyWrite.allowsEdit;
  const quoteChoices = quote ? quotePreviewChoices({
    companyWritable: companyWrite.allowsEdit,
    canEdit: canEditQuote,
    canUnlock: !!lock?.can_unlock,
    canRelock: !!lock?.can_relock,
    canVariation: !!lock?.can_variation,
    canCorrectClient: !!lock?.can_correct_client,
    lockActionsLive: !!lock && !!lockHeadline(lock),
  }) : [];
  const runQuoteChoice = (choiceId: string) => {
    setChoiceOpen(false);
    window.setTimeout(() => {
      if (!quote) return;
      if (choiceId === "edit") focusEditor.current();
      else if (choiceId === "full-builder") navigate(withReturnTo(`/admin/quote-builder?quoteId=${quote.id}`, returnToFromSearch(window.location.search)));
      else document.querySelector<HTMLButtonElement>(`[data-lock-action="${choiceId}"]`)?.click();
    }, 30);
  };

  // Tell the voice assistant which quote is open on screen.
  useRegisterAssistantContext({
    open_quote_id: id,
    open_quote_number: quote?.quote_number ?? undefined,
    open_quote_status: quote?.status ?? undefined,
    selected_customer_id: quote?.customer_id ?? undefined,
    selected_customer_name: quote?.customer_name ?? undefined,
  });

  const { data: items = [], isFetched: itemsFetched } = useQuery({
    queryKey: ["quote-document-items", id],
    queryFn: () => buildQuoteLineItems(id, quote?.visual_sections),
    enabled: !!id && !!quote,
  });




  const customer = quote?.customers || {};
  const subtotal = Number(quote?.subtotal) || 0;
  const taxAmount = Number(quote?.vat_amount) || 0;
  const total = Number(quote?.total) || 0;

  /** Standard workflow: only an accepted estimate may become a billable invoice. */
  const canConvert = String(quote?.status || "").toLowerCase() === "accepted";

  const { data: depositInvoice } = useQuery({
    queryKey: ["quote-deposit-invoice", id],
    enabled: !!id && canConvert,
    queryFn: () => fetchQuoteInvoice(id),
  });
  const showFullBuilder = quoteShowsProminentFullBuilder({
    canEdit: canEditQuote,
    quoteStatus: quote?.status,
    invoice: depositInvoice,
  });

  /** Re-read the document + line items after an inline edit (DB trigger recalcs totals). */
  const refreshDocument = () => {
    qc.invalidateQueries({ queryKey: ["quote-document", id] });
    qc.invalidateQueries({ queryKey: ["quote-document-items", id] });
  };

  // Mandy on the full builder hands "make the PDF" off here (?mandy=pdf); run it once.
  const [searchParams, setSearchParams] = useSearchParams();
  const mandyPdfRan = useRef(false);
  useEffect(() => {
    if (searchParams.get("mandy") !== "pdf" || mandyPdfRan.current || !quote || isLoading || !itemsFetched) return;
    mandyPdfRan.current = true;
    setSearchParams({}, { replace: true });
    void handlePdf();
  }, [searchParams, quote, isLoading, itemsFetched]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleConvert = async () => {
    if (!user?.id) return;
    setBusy("convert");
    try {
      if (!await checkLabour()) return; // missing prices block convert-to-invoice
      const invoiceId = await convertQuoteToInvoice(id, user.id);
      qc.invalidateQueries({ queryKey: ["quotes"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast({ title: "Draft invoice ready", description: "Nothing was sent. Check it and tap Send when ready." });
      navigate(`/admin/invoices/${invoiceId}`);
    } catch (e: any) {
      toast({ title: e.message || "Conversion failed", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!quote) {
    return (
      <div className="p-6">
        <p className="mt-8 text-center text-muted-foreground">Estimate not found</p>
      </div>
    );
  }

  return (
    <div className={`estimate-page mx-auto min-h-full ${livePreviewWide ? "max-w-[1760px]" : "max-w-4xl"} space-y-3 px-2 pt-2 pb-[calc(8rem+env(safe-area-inset-bottom,0px))] sm:px-3`}>
      {/* Header */}
      <div className="flex h-9 items-center justify-between print:hidden">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void goBack()} disabled={leaving} aria-label="Back">
          {leaving ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowLeft className="h-5 w-5" />}
        </Button>
        <h1 className="flex min-w-0 items-center gap-2 text-base font-bold">
          <span className="truncate"><span className="hidden sm:inline">Estimate </span>{quote.quote_number || "Estimate"}</span>
          <span className="print:hidden"><StatusPill status={quote.status} /></span>
          <span data-pdf-hide className="print:hidden"><QuoteEmailSendBadge quoteId={quote.id} onRetry={() => void docActions.handleSend()} /></span>
          <span data-pdf-hide className="ml-2 text-xs font-normal text-muted-foreground print:hidden" aria-live="polite">
            {loadBlocked ? "Not loaded" : pendingWrites > 0 || leaving ? "Saving…" : "Saved"}
          </span>
        </h1>
        <div className="flex items-center gap-1">
        {!readOnly && <Button variant="ghost" size="icon" className="h-8 w-8 print:hidden" aria-label="Ask Mandy (voice quote)" title="Ask Mandy — build with voice" onClick={() => { window.dispatchEvent(new Event("fl-voice-quote-open")); openMandyQuoteMode(); }}>
          <Mic className="h-4 w-4" />
        </Button>}
        {(() => {
          const staff = staffActions.itemsFor(quote as any).map((i) => ({ ...i, separatorBefore: false }));
          const admin = deleteArchive.itemsFor(quote as any).map((i) => ({ ...i, separatorBefore: !!i.separatorBefore && staff.some((x) => !x.hidden) }));
          const all = [...staff, ...admin];
          return all.some((i) => !i.hidden) ? <RowMenu items={all} /> : <div className="w-9" />;
        })()}
        </div>
        {staffActions.dialogs}
        {deleteArchive.dialogs}
      </div>

      {showFullBuilder && (
        <div className="print:hidden" data-testid="quote-top-actions">
          <Button type="button" data-testid="quote-edit-top" className="h-11 w-full rounded-lg bg-[#C2410C] font-semibold text-white hover:bg-[#9A3412] sm:w-auto" onClick={() => navigate(withReturnTo(`/admin/quote-builder?quoteId=${quote.id}`, returnToFromSearch(window.location.search)))}>
            <Pencil className="mr-2 h-4 w-4" /> Full builder
          </Button>
        </div>
      )}

      {/* Own full-width line under the header so it never crams the title row on a phone (Johan 2 Nov 14:52). */}
      <QuoteOptionChip quoteId={quote.id} groupId={quote.option_group_id} />

      <QuoteAcceptedLock quoteId={quote.id} lock={lock} onChanged={() => { refreshLock(); refreshDocument(); }} />

      <ArchivedQuoteBanner quote={quote} onUnarchive={deleteArchive.isAdmin ? () => void deleteArchive.unarchive(quote) : undefined} />

      <AcceptedWorkSection quoteId={quote.id} />

      {/* One surface: the estimate document IS the editor */}
      <QuoteProvider quoteId={quote.id}>
        {/* Locked (accepted/invoiced): the document stays visible but can't be touched; the server refuses edits anyway. */}
        <div data-quote-readonly={readOnly ? "true" : undefined} className="space-y-3">
        {/* Quote-by-voice: mutates this same live quote via QuoteContext. */}
        {!readOnly && <VoiceQuoteStrip compact vatRate={Number(quote.vat_rate) || 0.15} onChanged={refreshDocument} />}
        {/* Mandy (Grok dock) quote actions — same QuoteContext + PDF handler as the buttons. */}
        {!readOnly && <MandyQuoteActions vatRate={Number(quote.vat_rate) || 0.15} onPdf={handlePdf} onChanged={refreshDocument} />}
        <EstimateBuilder
          pdfBasket={pdfBasket}
          quoteNumber={quote.quote_number}
          issueDate={quote.created_at}
          validUntil={quote.valid_until}
          customerName={customer.name || quote.customer_name || "Customer"}
          customerCompany={customer.company_name}
          customerAddress={customer.address}
          customerEmail={customer.email}
          customerPhone={customer.phone}
          customerVat={customer.vat_number}
          vatRate={Number(quote.vat_rate) || 0.15}
          notes={quote.notes}
          termsText={quote.terms_text}
          onChanged={refreshDocument}
          hideClientNote
          readOnly={readOnly}
          onDocumentPress={quoteChoices.length > 0 ? () => setChoiceOpen(true) : undefined}
          focusEditorRef={focusEditor}
        />
        </div>
        {/* Quote settings & notes: moved from the top (Johan 00:08); collapsed by default, all controls unchanged. */}
        <QuoteDocumentsBox quoteId={quote.id} companyId={(quote as any).company_id ?? null} />
        <QuoteDrawingsBox quoteId={quote.id} companyId={(quote as any).company_id ?? null} />
        <div {...inertIf(readOnly)}>
        <QuoteSettingsPanel quoteId={quote.id} status={quote.status} unitCards={quote.show_unit_cards !== false} note={quote.notes}>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
            <span className="text-sm text-muted-foreground">Status</span>
            <StatusPill status={quote.status} />
            <SentManuallyBadge doc={quote as any} />
            <MarkSentManuallyButton kind="quote" id={quote.id} status={quote.status} onDone={() => { refreshDocument(); qc.invalidateQueries({ queryKey: ["quotes"] }); }} />
            {canConvert && <DepositPaymentChip invoice={depositInvoice} accepted />}
            <span className="text-xs text-muted-foreground">Created {new Date(quote.created_at).toLocaleDateString("en-ZA")}</span>
          </div>
          <PaymentPlanPicker quoteId={quote.id} onSaved={() => qc.invalidateQueries({ queryKey: ["quote-payment-plan-name", quote.id] })} />
          <QuoteUnitCardsToggle quoteId={quote.id} onChanged={refreshDocument} />
          <ClientNoteBox onChanged={refreshDocument} />
          <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => window.dispatchEvent(new Event("fl-voice-quote-open"))}>
            <Mic className="h-4 w-4" /> Ask Mandy (type or talk)
          </Button>
        </QuoteSettingsPanel>
        </div>
      </QuoteProvider>


      {/* Actions */}
      <QuoteActionBar busy={docActions.busy} onSave={docActions.handleSave} hideSave={readOnly} onPdf={() => void handlePdf()} onSend={docActions.handleSend} sendSecondary={canConvert} onPrint={docActions.handlePrint} className="pt-2" />
      <div className="flex flex-wrap justify-end gap-2 pt-2 print:hidden">
        {showFullBuilder && <Button variant="outline" onClick={() => navigate(withReturnTo(`/admin/quote-builder?quoteId=${quote.id}`, returnToFromSearch(window.location.search)))}>
          <Pencil className="mr-2 h-4 w-4" /> Full builder / Visual PDF
        </Button>}
        {/* p113: Convert is the primary step only once accepted; before that it was a disabled brand button (dead tap). */}
        {/* p115 (Johan t2044): accepted → "Send deposit invoice" opens the existing deposit invoice ready to send; nothing is emailed from here.
            The deposit invoice already exists from acceptance. Without one, the old convert stays, labelled honestly as a draft. */}
        {canConvert && depositInvoice && !["paid"].includes(String(depositInvoice.status)) && (
          <Button variant="brand" onClick={() => navigate(`/admin/invoices/${depositInvoice.id}`)} data-testid="estimate-send-deposit">
            <Send className="mr-2 h-4 w-4" /> Send deposit invoice
          </Button>
        )}
        {canConvert && (!depositInvoice || String(depositInvoice.status) === "paid") && <Button variant="brand" onClick={handleConvert} disabled={busy === "convert"} data-testid="estimate-convert">
          {busy === "convert" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-2 h-4 w-4" />}
          {depositInvoice ? "Create balance invoice (draft)" : "Create invoice (draft)"}
        </Button>}
      </div>

      {docActions.portals}
      <DocumentChoiceDialog open={choiceOpen} onOpenChange={setChoiceOpen} title={canEditQuote ? "Quote" : "Locked quote"} choices={quoteChoices} onSelect={runQuoteChoice} />
    </div>
  );
};

export default AdminEstimateDetailPage;
