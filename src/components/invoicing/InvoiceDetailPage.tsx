import { Link } from "react-router-dom";
import { HOUSE_EMBED, invoiceHouseLabel, invoiceHouseHref } from "@/lib/invoiceHouse";
import { clientHref, jobHref } from "@/lib/recordLinks";
import { DeliveredHint, useDeliveredSuggestions } from "@/components/invoicing/DeliveredCodes";
import { BalanceDueBlock } from "@/components/invoicing/BalanceDueBlock";
import FinalInvoiceSendDialog from "@/components/invoicing/FinalInvoiceSendDialog";
import { CUSTOMER_BILLTO_COLUMNS, resolveBillTo } from "@/lib/billTo";
import { useState, useEffect, useRef } from "react";
import { MarkSentManuallyButton, SentManuallyBadge } from "@/components/documents/MarkSentManually";
import { ArrowLeft, Loader2, Send, CheckCircle, Printer, Download, Share2, Phone, Mail, MapPin, MessageCircle, Copy, Pencil, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { refreshOnVisit } from "@/lib/queryDefaults";
import { useToast } from "@/hooks/use-toast";
import SendInvoiceEmailButton from "@/components/invoicing/SendInvoiceEmailButton";
import { generateAndUploadPDF, downloadInvoicePDF, printInvoicePDF, shareInvoice, sendViaWhatsApp } from "@/lib/invoicePDF";
import { sumSettled } from "@/lib/payments";
import { invoiceStamps, type StampPayment } from "@/lib/invoiceStamps";
import PaymentRecorder from "@/components/invoicing/PaymentRecorder";
import PaymentSchedulePanel from "@/components/invoicing/PaymentSchedulePanel";
import { InvoiceExpectCard } from "@/components/expected/PayExpectCards";
import CreditNotesPanel from "@/components/invoicing/CreditNotesPanel";
import PurchaseOrdersPanel from "@/components/invoicing/PurchaseOrdersPanel";
import { creditedByInvoice, fetchCreditNotes, type CreditNoteRow } from "@/lib/creditNotes";
import InvoiceDocument from "@/components/invoicing/InvoiceDocument";
import InvoiceCoversLine, { type CoverHouse } from "@/components/invoicing/InvoiceCoversLine";
import CreateInvoicePage from "@/components/invoicing/CreateInvoicePage";
import { useAuth } from "@/contexts/AuthContext";
import { useSalesRep } from "@/hooks/useSalesRep";
import { useCompanyWritable } from "@/hooks/useCompanyWritable";
import { canOfferCreditNote, invoicePreviewChoices } from "@/lib/documentPreviewChoices";
import DocumentChoiceDialog from "@/components/documents/DocumentChoiceDialog";
import PreviewClickSurface from "@/components/documents/PreviewClickSurface";
import { InvoiceDueDateEdit } from "./InvoiceDueDateEdit";
import { ExpectedFinalPaymentField } from "./ExpectedFinalPaymentField";
import { invoicePageDateControls } from "@/lib/expectedDateEdit";
import { retentionAttention, retentionExpectedDate } from "@/lib/retentionAttention";
import { johannesburgToday } from "@/lib/projectPaymentLines";
import { documentProfile, fetchCompanyProfiles, profileTermsInfo, type CompanyProfile } from "@/lib/companyProfiles";


import HelpTip from "@/components/help/HelpTip";
import DocumentStyleSwitch from "@/components/quoting/DocumentStyleSwitch";
import { formatRand } from "@/utils/formatRand";
import { ArchivedRecordBanner } from "@/components/archive/ArchivedRecordBanner";
import { useRole } from "@/hooks/useRole";
import VoidInvoiceDialog from "@/components/invoicing/VoidInvoiceDialog";
import { invoiceIsVoid } from "@/lib/voidInvoice";

interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
  rate?: number;
  amount: number;
  line_name?: string | null;
  room_label?: string | null;
}

interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
  service_id: string | null;
  line_name?: string | null;
  room_label?: string | null;
  sort_order?: number | null;
}

interface InvoiceDetailPageProps {
  invoiceId: string;
  onBack: () => void;
  onUpdate?: () => void;
}

const getStatusBadge = (status: string) => {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    draft: { bg: "bg-muted", text: "text-muted-foreground", label: "Draft" },
    sent: { bg: "bg-blue-500", text: "text-white", label: "Sent" },
    partially_paid: { bg: "bg-amber-500", text: "text-white", label: "Partially Paid" },
    paid: { bg: "bg-green-500", text: "text-white", label: "Paid" },
    overdue: { bg: "bg-red-500", text: "text-white", label: "Overdue" },
    void: { bg: "bg-muted", text: "text-muted-foreground", label: "Void" },
    cancelled: { bg: "bg-muted", text: "text-muted-foreground", label: "Cancelled" },
  };
  const c = config[status] || { bg: "bg-muted", text: "text-muted-foreground", label: status };
  return <Badge className={`${c.bg} ${c.text} text-xs px-3 py-1`}>{c.label}</Badge>;
};

const formatCurrency = (amount: number) =>
  formatRand(Number(amount) || 0);

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });

const InvoiceDetailPage = ({ invoiceId, onBack, onUpdate }: InvoiceDetailPageProps) => {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [updating, setUpdating] = useState(false);
  const [generatingPDF, setGeneratingPDF] = useState(false);
  const detail = useQuery({
    queryKey: ["invoice-detail", invoiceId],
    ...refreshOnVisit,
    queryFn: async () => {
      const [invoiceResult, itemsResult, paymentsResult] = await Promise.all([
        supabase.from("invoices").select(`*, ${HOUSE_EMBED}`).eq("id", invoiceId).single(),
        supabase.from("invoice_items").select("*").eq("invoice_id", invoiceId).order("sort_order" as any, { ascending: true }).order("created_at", { ascending: true }),
        supabase.from("payments").select("amount, status, gateway, payment_date, created_at").eq("invoice_id", invoiceId),
      ]);
      if (invoiceResult.error) throw invoiceResult.error;
      const payRows = ((paymentsResult.data as any[]) || []) as StampPayment[];
      return {
        invoice: invoiceResult.data,
        items: (itemsResult.data as unknown as InvoiceItem[]) || [],
        amountPaid: sumSettled((paymentsResult.data as any[]) || []),
        paymentCount: ((paymentsResult.data as any[]) || []).filter((p: { amount?: number | string | null }) => Number(p.amount) > 0).length,
        payRows,
        credits: await fetchCreditNotes([invoiceId]),
      };
    },
  });
  const covers = useQuery({
    queryKey: ["invoice-covers", invoiceId],
    ...refreshOnVisit,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("invoice_covers", { p_invoice: invoiceId });
      if (error) return [] as CoverHouse[];
      return ((data?.houses || []) as CoverHouse[]);
    },
  });
  const invoice = detail.data?.invoice ?? null;
  const invoiceItems = detail.data?.items ?? [];
  const amountPaid = detail.data?.amountPaid ?? 0;
  const paymentCount = detail.data?.paymentCount ?? 0;
  const payRows = detail.data?.payRows ?? [];
  const credits = detail.data?.credits ?? [];
  const loading = detail.isPending;
  const refreshInvoice = () => {
    void qc.invalidateQueries({ queryKey: ["invoice-detail", invoiceId] });
    void qc.invalidateQueries({ queryKey: ["invoices", "list"] });
  };
  const patchInvoice = (partial: Record<string, unknown>) => {
    qc.setQueryData(["invoice-detail", invoiceId], (old: { invoice?: Record<string, unknown> } | undefined) =>
      old?.invoice ? { ...old, invoice: { ...old.invoice, ...partial } } : old);
  };
  const headerRef = useRef<HTMLDivElement | null>(null);
  const [showMobileBar, setShowMobileBar] = useState(false);
  const [profiles, setProfiles] = useState<CompanyProfile[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const { user } = useAuth();
  const { isAdmin, isDispatcher } = useRole();
  const { isSalesRep } = useSalesRep();
  const companyWrite = useCompanyWritable((invoice as { company_id?: string | null } | null)?.company_id ?? null);

  useEffect(() => { fetchCompanyProfiles().then(setProfiles); }, []);
  // Display-only: client's company name + Site line (linked location, else lead address). Saved bill-to is never rewritten.
  const [billExtra, setBillExtra] = useState<{ company: string | null; site: string | null }>({ company: null, site: null });
  useEffect(() => {
    if (!invoice) return;
    let off = false;
    (async () => {
      const [c, loc, lead] = await Promise.all([
        invoice.customer_id ? (supabase.from("customers") as any).select(CUSTOMER_BILLTO_COLUMNS).eq("id", invoice.customer_id).maybeSingle() : Promise.resolve({ data: null }),
        invoice.location_id ? (supabase.from("customer_locations") as any).select("address").eq("id", invoice.location_id).maybeSingle() : Promise.resolve({ data: null }),
        invoice.lead_id ? (supabase.from("leads") as any).select("customer_address").eq("id", invoice.lead_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      if (off) return;
      const company = c.data ? resolveBillTo({ customer: c.data, fallbackName: invoice.customer_name }).company : null;
      setBillExtra({ company: company && company !== invoice.customer_name ? company : null, site: loc.data?.address || lead.data?.customer_address || null });
    })();
    return () => { off = true; };
  }, [invoice?.id, invoice?.customer_id, invoice?.location_id, invoice?.lead_id]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => setShowMobileBar(!entry.isIntersecting),
      { threshold: 0 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [loading, invoice?.id]);

  // Use invoice_items if available, otherwise fall back to JSONB line_items
  const displayItems: LineItem[] = invoiceItems.length > 0
    ? invoiceItems.map(i => ({ description: i.description, quantity: i.quantity, unit_price: i.unit_price, amount: i.amount, line_name: i.line_name, room_label: i.room_label }))
    : (invoice?.line_items as any[] || []).map((i: any) => ({
        description: i.description,
        quantity: i.quantity,
        unit_price: i.rate || i.unit_price || 0,
        amount: i.amount,
      }));
  const deliveredHints = useDeliveredSuggestions(invoice?.id, displayItems.map((i) => ({ description: i.description || "" })));

  const docProfile = documentProfile(invoice, profiles);
  const isDraft = invoice?.status === "draft";
  const canEditDraft = isDraft && companyWrite.allowsEdit;
  const outstanding = invoice
    ? Math.max(0, Math.round(((Number(invoice.grand_total) || 0) - amountPaid - (creditedByInvoice(credits).get(invoice.id) || 0)) * 100) / 100)
    : 0;
  const invoiceChoices = invoice
    ? invoicePreviewChoices({
        status: invoice.status,
        companyWritable: companyWrite.allowsEdit,
        canCreditNote: canOfferCreditNote({ status: invoice.status, isSalesRep, outstanding }),
      })
    : [];
  const editDraft = () => { if (invoice) setEditingId(invoice.id); };
  const dateControls = invoice ? invoicePageDateControls({
    status: invoice.status,
    paid: amountPaid,
    total: Number(invoice.grand_total) || 0,
    balance: outstanding,
    depositAmount: (invoice as { deposit_amount?: number | null }).deposit_amount,
    notes: invoice.notes,
  }) : { retentionOnly: false, showDueChange: false, showExpectedFinal: false };

  // Only non-payment transitions (draft → sent). Paid/partially_paid are
  // derived by the DB from recorded payments — never written here.
  const updateStatus = async (newStatus: "sent") => {
    setUpdating(true);
    const updateData: any = {
      status: newStatus,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from("invoices")
      .update(updateData)
      .eq("id", invoiceId);

    if (error) {
      toast({ title: "Error", description: "Failed to update invoice", variant: "destructive" });
    } else {
      toast({ title: "Updated ✅", description: `Invoice marked as ${newStatus}` });
      patchInvoice({ status: newStatus, ...updateData });
      onUpdate?.();
    }
    setUpdating(false);
  };

  const getInvoiceDataForPDF = () => ({
    id: invoice.id,
    invoice_number: invoice.invoice_number,
    customer_name: invoice.customer_name,
    customer_phone: invoice.customer_phone,
    customer_email: invoice.customer_email,
    customer_address: invoice.customer_address,
    issue_date: invoice.issue_date || invoice.created_at,
    due_date: invoice.due_date,
    status: invoice.status,
    line_items: displayItems,
    subtotal: invoice.subtotal,
    tax_rate: invoice.tax_rate,
    tax_amount: invoice.tax_amount,
    grand_total: invoice.grand_total,
    payment_method: invoice.payment_method,
    notes: invoice.notes,
    termsCompany: profileTermsInfo(docProfile),
  });

  const handleDuplicate = async () => {
    setDuplicating(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase.rpc as any)("duplicate_invoice", { p_invoice: invoice.id });
    setDuplicating(false);
    if (error || !data) {
      toast({ title: "Couldn't duplicate", description: error?.message || "Try again", variant: "destructive" });
      return;
    }
    toast({ title: "Duplicated as a new draft", description: "Check the client, dates and lines, then save." });
    onUpdate?.();
    setEditingId(data as string);
  };

  const runInvoiceChoice = (id: string) => {
    setChoiceOpen(false);
    if (id === "edit") editDraft();
    else if (id === "duplicate") void handleDuplicate();
    else if (id === "credit-note") document.querySelector<HTMLButtonElement>("[data-testid='new-credit-note']")?.click();
  };

  const handleDownloadPDF = async () => {
    setGeneratingPDF(true);
    try {
      await downloadInvoicePDF(getInvoiceDataForPDF());
      toast({ title: "PDF Downloaded 📄" });
    } catch (err) {
      console.error("Download PDF error:", err);
      toast({ title: "Error", description: "Failed to generate PDF", variant: "destructive" });
    }
    setGeneratingPDF(false);
  };

  const handleGenerateAndShare = async () => {
    setGeneratingPDF(true);
    try {
      const pdfUrl = await generateAndUploadPDF(getInvoiceDataForPDF());
      if (pdfUrl) {
        patchInvoice({ pdf_url: pdfUrl });
      }
      const shared = await shareInvoice(getInvoiceDataForPDF(), pdfUrl);
      if (!shared) {
        toast({ title: "Copied! 📋", description: "Invoice details copied to clipboard" });
      }
    } catch {
      toast({ title: "Error", description: "Failed to generate PDF", variant: "destructive" });
    }
    setGeneratingPDF(false);
  };

  const handleWhatsApp = async () => {
    setGeneratingPDF(true);
    try {
      let pdfUrl = invoice.pdf_url;
      if (!pdfUrl) {
        pdfUrl = await generateAndUploadPDF(getInvoiceDataForPDF());
        if (pdfUrl) patchInvoice({ pdf_url: pdfUrl });
      }
      sendViaWhatsApp(getInvoiceDataForPDF(), pdfUrl);
    } catch {
      sendViaWhatsApp(getInvoiceDataForPDF());
    }
    setGeneratingPDF(false);
  };

  if (editingId) {
    return (
      <CreateInvoicePage
        agentId={user?.id || invoice?.agent_id || ""}
        editInvoiceId={editingId}
        onBack={() => { setEditingId(null); refreshInvoice(); }}
        onSuccess={() => { setEditingId(null); onUpdate?.(); onBack(); }}
      />
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="p-4">
        <p className="text-center text-muted-foreground mt-8">{detail.isError ? "Failed to load invoice" : "Invoice not found"}</p>
      </div>
    );
  }

  const docActions = (size: "sm" | "default" = "sm") => (
    <>
      <Button variant="ghost" size={size} className="h-9 rounded-md text-xs" onClick={handleDownloadPDF} disabled={generatingPDF}>
        {generatingPDF ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />} PDF
      </Button>
      {invoice.customer_phone && (
        <Button variant="ghost" size={size} className="h-9 rounded-md text-xs" onClick={handleWhatsApp} disabled={generatingPDF}>
          <MessageCircle className="h-3.5 w-3.5 mr-1" /> WhatsApp
        </Button>
      )}
      <Button variant="ghost" size={size} className="h-9 rounded-md text-xs" onClick={() => void printInvoicePDF(getInvoiceDataForPDF())}>
        <Printer className="h-3.5 w-3.5 mr-1" /> Print
      </Button>
    </>
  );

  return (
    <div className="v8-scope max-w-4xl mx-auto p-4 space-y-4 pb-24 md:pb-4">
      {/* Header */}
      <div ref={headerRef} className="v8-navy flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2">
          {/* One back arrow: the shared header BackButton (Johan 31 Oct). */}
          <h1 className="text-lg font-bold">{invoiceHouseLabel(invoice as any) ? <>{invoiceHouseHref(invoice as any) ? <Link to={invoiceHouseHref(invoice as any)!} data-testid="invoice-house" className="text-[#157098] hover:underline">{invoiceHouseLabel(invoice as any)}</Link> : <span data-testid="invoice-house">{invoiceHouseLabel(invoice as any)}</span>} · Invoice {invoice.invoice_number}</> : "Invoice"}</h1>
          {((invoice as any).customer_id || (invoice as any).job_id) && <div className="flex gap-3 text-xs" data-testid="invoice-record-links">
            {(invoice as any).customer_id && <Link to={clientHref((invoice as any).customer_id)} className="underline opacity-90 hover:opacity-100">Client ↗</Link>}
            {(invoice as any).job_id && <Link to={jobHref((invoice as any).job_id)} className="underline opacity-90 hover:opacity-100">Job ↗</Link>}</div>}
          {getStatusBadge(invoice.status)}<SentManuallyBadge doc={invoice as any} className="ml-1" />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1 min-w-0">
          <DocumentStyleSwitch companyId={(invoice as any).company_id ?? null} />
          {docActions()}
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={handleGenerateAndShare} disabled={generatingPDF}>
            {generatingPDF ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <ArchivedRecordBanner
        at={(invoice as { archived_at?: string | null }).archived_at}
        restoreLabel="Unarchive"
        onRestore={(isAdmin || isDispatcher) && ["void", "cancelled", "canceled"].includes(String(invoice.status || "").toLowerCase()) ? () => {
          void (async () => {
            const { error } = await (supabase.rpc as any)("archive_void_invoice", { p_invoice_id: invoice.id, p_archive: false });
            if (error) toast({ title: "Could not unarchive", description: error.message, variant: "destructive" });
            else { toast({ title: "Invoice unarchived" }); refreshInvoice(); onUpdate?.(); }
          })();
        } : undefined}
      />
      <InvoiceCoversLine houses={covers.data || []} />
      {invoiceIsVoid(invoice.status) && (
        <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm" data-testid="invoice-voided-banner">
          <p className="font-medium">Void invoice {invoice.invoice_number}</p>
          <p className="text-muted-foreground">
            {(invoice as { void_reason?: string | null }).void_reason || "No reason recorded"}
            {(invoice as { voided_at?: string | null }).voided_at ? ` · ${formatDate(String((invoice as { voided_at?: string | null }).voided_at))}` : ""}
          </p>
        </div>
      )}
      <BalanceDueBlock ownerStrip invoiceId={invoice.id} onRecordPayment={() => {
        const box = document.getElementById("invoice-payment-recorder");
        const form = box?.querySelector<HTMLElement>('[data-testid="record-payment-form"]');
        (form || box)?.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => form?.querySelector<HTMLInputElement>('input[type="number"]')?.focus(), 350);
      }} />
      {(() => {
        const dueRow = dateControls.showDueChange;
        const editButton = canEditDraft ? (
          <Button type="button" data-testid="invoice-edit-top" className="h-11 w-full rounded-lg bg-[#C2410C] font-semibold text-white hover:bg-[#9A3412] sm:w-auto" onClick={editDraft}>
            <Pencil className="mr-2 h-4 w-4" /> Edit invoice
          </Button>
        ) : null;
        if (!dueRow && !editButton) return null;
        return (
          <div className="print:hidden mx-auto flex w-full max-w-[820px] justify-end" data-testid="invoice-top-actions">
            {dueRow ? <InvoiceDueDateEdit invoice={invoice} onDone={() => { refreshInvoice(); onUpdate?.(); }} trailing={editButton} /> : editButton}
          </div>
        );
      })()}
      {dateControls.showExpectedFinal ? <ExpectedFinalPaymentField invoice={invoice} onDone={() => { refreshInvoice(); onUpdate?.(); }} /> : null}
      {deliveredHints.length > 0 && (
        <div className="print:hidden rounded-md border p-2 space-y-1" data-testid="delivered-panel">
          <div className="text-xs font-medium text-muted-foreground">Delivered units for this job{invoice.status !== "draft" ? " – invoice locked, suggestion only" : ""}</div>
          {deliveredHints.map((d) => (
            <div key={d.lineIndex} className="text-xs"><span className="text-muted-foreground">Line {d.lineIndex + 1}: {(displayItems[d.lineIndex]?.description || "").slice(0, 60)}</span>
              <DeliveredHint s={d} /></div>
          ))}
        </div>
      )}
      {/* FreshBooks-style invoice document (screen + print/PDF). A tap on the page opens the same actions as the buttons. */}
      <PreviewClickSurface enabled={invoiceChoices.length > 0} label="Invoice options" testId="invoice-preview-surface" onOpen={() => setChoiceOpen(true)}>
      <InvoiceDocument
        invoiceNumber={invoice.invoice_number}
        reference={invoiceHouseLabel(invoice as any, true)}
        termsCompany={profileTermsInfo(docProfile)}
        status={invoice.status}
        issueDate={invoice.issue_date || invoice.created_at}
        dueDate={invoice.due_date}
        customerName={invoice.customer_name}
        customerAddress={invoice.customer_address}
        customerCompany={billExtra.company}
        siteAddress={billExtra.site}
        customerEmail={invoice.customer_email}
        customerPhone={invoice.customer_phone}
        items={displayItems}
        subtotal={Number(invoice.subtotal) || 0}
        taxRate={Number(invoice.tax_rate) || 15}
        taxAmount={Number(invoice.tax_amount) || 0}
        grandTotal={Number(invoice.grand_total) || 0}
        amountPaid={amountPaid}
        credited={creditedByInvoice(credits).get(invoice.id) || 0}
        notes={invoice.notes}
        profile={docProfile}
        billedToVat={invoice.billed_to_vat_number}
        discountAmount={Number(invoice.discount_amount) || 0}
        depositAmount={invoice.deposit_amount}
        depositType={invoice.deposit_type}
        depositValue={invoice.deposit_value}
        stamps={invoiceStamps(invoice as any, payRows, creditedByInvoice(credits).get(invoice.id) || 0)}
      />
      </PreviewClickSurface>


      {/* Expected deposit / final payment dates (feeds cash flow) */}
      <PaymentSchedulePanel invoiceId={invoice.id} refreshKey={amountPaid} />
      <InvoiceExpectCard invoiceId={invoice.id} />

      {/* Payments — record & history (auto-updates invoice status via DB trigger) */}
      <div className="flex items-center justify-end -mb-2">
        <HelpTip title="Payments" side="left">
          Recording a payment auto-updates this invoice's status: any payment →
          <strong> Partially Paid</strong>, full balance → <strong>Paid</strong>. No manual toggling needed.
        </HelpTip>
      </div>
      <div id="invoice-payment-recorder">
        <PaymentRecorder
          invoiceId={invoice.id}
          invoiceTotal={Number(invoice.grand_total)}
          credited={creditedByInvoice(credits).get(invoice.id) || 0}
          onChange={() => { refreshInvoice(); onUpdate?.(); }}
        />
      </div>

      {/* Draft supplier POs (office only, manual, never emailed) */}
      <PurchaseOrdersPanel invoice={invoice} />

      {/* Accounting step 2: credit notes / write-offs (office only; reps see their own invoices' notes) */}
      <CreditNotesPanel
        invoice={invoice}
        outstanding={outstanding}
        credits={credits}
        onChange={() => { refreshInvoice(); onUpdate?.(); }}
      />

      <div className="print:hidden">
        <div className="w-full space-y-2">
          <div className="flex gap-2">
            {canEditDraft ? (
              <Button variant="outline" className="flex-1 h-11 rounded-lg" data-testid="invoice-edit-bottom" onClick={editDraft}>
                <Pencil className="h-4 w-4 mr-2" /> Edit draft
              </Button>
            ) : isDraft ? null : (
              <p className="flex flex-1 items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5" /> Sent invoices are locked. Duplicate it, or use a credit note.
              </p>
            )}
            <Button variant="outline" className="flex-1 h-11 rounded-lg" onClick={handleDuplicate} disabled={duplicating}>
              {duplicating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Copy className="h-4 w-4 mr-2" />} Duplicate
            </Button>
          </div>
          {isAdmin && companyWrite.allowsEdit && !invoiceIsVoid(invoice.status) && (
            <VoidInvoiceDialog
              invoice={invoice}
              amountPaid={amountPaid}
              paymentCount={paymentCount}
              onVoided={() => { refreshInvoice(); onUpdate?.(); }}
            />
          )}
          {/* Primary action based on status */}
          {/* Final balance due -> Send final invoice is the one orange button; Record payment is secondary (Johan simpler rule, 1 Nov). */}
          {/* Mark as sent without emailing: dialog asks how (WhatsApp / handed over / other), server logs + notifies the owner. */}
          {/* No deposit in the chain → same action, labelled 'Send reminder' (Johan 1 Nov 22:06). */}
          {/* Final invoice (Johan 30 Oct): deposit paid, balance open → orange primary next step. Opens WhatsApp with the invoice PDF + balance. */}
          {dateControls.retentionOnly && outstanding > 0.005 && (() => {
            const held = retentionAttention({
              status: invoice.status,
              paid: amountPaid,
              total: Number(invoice.grand_total) || 0,
              balance: outstanding,
              depositAmount: (invoice as { deposit_amount?: number | null }).deposit_amount,
              notes: invoice.notes,
              retentionDate: retentionExpectedDate(invoice as { expected_retention_date?: string | null; expected_final_date?: string | null; due_date?: string | null; due_date_source?: string | null }),
              today: johannesburgToday(),
            });
            return (
            <p data-testid="waiting-on-retention" className="flex min-h-11 items-center justify-center rounded-xl bg-muted px-3 text-sm font-medium text-muted-foreground">
              {held.note || `Waiting on retention · ${formatCurrency(outstanding)}`}
            </p>
            );
          })()}
          {!dateControls.retentionOnly && !["draft", "void", "cancelled"].includes(invoice.status) && (amountPaid > 0.005 || ["sent", "overdue", "partially_paid", "part_paid"].includes(invoice.status)) && Number(invoice.grand_total) - amountPaid > 0.005 && (
            <FinalInvoiceSendDialog reminder={!(Number((invoice as any).deposit_amount) > 0) && !(amountPaid > 0.005)} invoice={invoice} balance={Math.max(0, Number(invoice.grand_total) - amountPaid)}
              autoOpen={typeof window !== "undefined" && new URLSearchParams(window.location.search).get("final") === "1"}
              retentionOnly={dateControls.retentionOnly}
              onDone={() => { refreshInvoice(); onUpdate?.(); qc.invalidateQueries({ queryKey: ["invoice-reminder-state"] }); }} />
          )}
          <SendInvoiceEmailButton invoiceId={invoice.id} status={invoice.status} className={isDraft ? "w-full h-11 rounded-lg font-semibold bg-[#C2410C] text-white hover:bg-[#9A3412]" : "w-full h-11 rounded-lg font-semibold border border-input bg-background text-foreground hover:bg-muted"} onEdit={canEditDraft ? editDraft : undefined} onSent={() => { refreshInvoice(); onUpdate?.(); }} />
          <MarkSentManuallyButton kind="invoice" id={invoice.id} status={invoice.status} size="default" className="w-full h-11 rounded-lg font-semibold" onDone={() => { refreshInvoice(); onUpdate?.(); }} />
          {/* Paid is DERIVED from recorded payments — never set directly. */}
          {(invoice.status === "sent" || invoice.status === "partially_paid" || invoice.status === "overdue") &&
            Number(invoice.grand_total) - amountPaid > 0.005 && (
            <Button
              variant="default"
              className={(!["draft", "void", "cancelled"].includes(invoice.status) && (amountPaid > 0.005 || ["sent", "overdue", "partially_paid", "part_paid"].includes(invoice.status)) && Number(invoice.grand_total) - amountPaid > 0.005) ? "w-full h-11 rounded-lg font-semibold border border-input bg-background text-foreground hover:bg-muted" : "w-full h-11 rounded-lg font-semibold bg-[#C2410C] text-white hover:bg-[#9A3412]"}
              data-testid="invoice-record-payment"
              onClick={() => document.getElementById("invoice-payment-recorder")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            >
              <CheckCircle className="h-4 w-4 mr-2" />
              Record Payment ({formatCurrency(Math.max(0, Number(invoice.grand_total) - amountPaid))} due)
            </Button>
          )}

        </div>
      </div>

      <DocumentChoiceDialog open={choiceOpen} onOpenChange={setChoiceOpen} title={isDraft ? "Draft invoice" : "Invoice"} choices={invoiceChoices} onSelect={runInvoiceChoice} />

      {/* Mobile-only quiet footer, shown once the header toolbar scrolls away */}
      {showMobileBar && (
        <div className="md:hidden print:hidden fixed bottom-0 inset-x-0 z-30 bg-background/95 backdrop-blur border-t border-border">
          <div className="max-w-4xl mx-auto flex items-center justify-around gap-1 px-3 py-2">
            {docActions()}
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceDetailPage;
