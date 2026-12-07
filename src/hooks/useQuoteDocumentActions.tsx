/**
 * Save draft / Send / Download PDF / Print for one quote — shared by the estimate page and the
 * Quote Builder (QuoteActionBar). Moved from AdminEstimateDetailPage; behaviour unchanged.
 */
import { logPdfActivity } from "@/lib/pdfActivity";
import { useEffect, useState, type ReactNode } from "react";
import { pdfStep as withTimeout } from "@/lib/pdfTimeout";
import { clearAllR0 } from "@/lib/r0Highlight";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import QuotePdfViewer from "@/components/quoting/QuotePdfViewer";
import { printPdfBlob } from "@/lib/printPdf";
import { renderClientQuotePdfBlob } from "@/lib/renderClientQuotePdf";
import ClientQuotePdfRoot from "@/components/quoting/ClientQuotePdfRoot";
import { ensureQuoteReadyToSend } from "@/lib/quoteSend";
import { QuoteUnitImagesError, fetchMissingUnitImages } from "@/lib/findProductImage";
import MissingUnitImagesDialog from "@/components/quoting/MissingUnitImagesDialog";
import type { MissingUnitImage } from "@/lib/quoteUnitImages";
import SendQuoteDialog from "@/components/quoting/SendQuoteDialog";
import { quoteSaveBlockedReason, waitForQuoteWrites } from "@/contexts/QuoteContext";
import { quoteVatAndTotal } from "@/utils/quoteTransformers";
import { missingLabourFor, normalizeLabourMode } from "@/lib/areaLabour";
import { blockR0Quote, markR0Quote, draftR0Toast } from "@/lib/zeroPriceGuard";
import type { R0Offender } from "@/lib/r0Highlight";
import { warnMissingLabour } from "@/lib/labourWarning";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type QuoteDocBusy = "save" | "send" | "pdf" | null;

export function useQuoteDocumentActions(quoteId: string | null | undefined, opts: { beforeWrite?: () => Promise<void> | void; onChanged?: () => void } = {}) {
  const id = quoteId || "";
  const { toast } = useToast();
  const qc = useQueryClient();
  const { settings } = useCompanySettings();
  const [busy, setBusy] = useState<QuoteDocBusy>(null);
  // Missing-price red is per quote: clear it when leaving / switching quotes.
  useEffect(() => () => clearAllR0(), [id]);
  const [clientPdf, setClientPdf] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [pdfView, setPdfView] = useState<{ url: string; fileName: string; title: string } | null>(null);
  const closePdfView = () => setPdfView((v) => { if (v) URL.revokeObjectURL(v.url); return null; });
  const [missingLabour, setMissingLabour] = useState<{ id: string; name: string }[]>([]);
  const [missingImages, setMissingImages] = useState<MissingUnitImage[]>([]);
  const [pendingPdfMode, setPendingPdfMode] = useState<"download" | "print" | null>(null);

  const { data: quote } = useQuery({
    queryKey: ["quote-document", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("quotes").select("*, customers(name, company_name, address, email, phone)").eq("id", id).maybeSingle();
      if (error) throw error;
      return data as any;
    },
    enabled: !!id,
  });
  const customer = quote?.customers || {};

  const flush = async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    await opts.beforeWrite?.();
    await waitForQuoteWrites(5000);
  };

  /** draft = true: missing prices only marked red (save goes ahead); otherwise they block. */
  let draftMissing: R0Offender[] = [];
  const checkLabour = async (draft?: boolean | unknown) => {
    const [areaRes, lineRes, modeRes] = await Promise.all([
      supabase.from("quote_areas").select("id, name").eq("quote_id", id).order("sort_order"),
      supabase.from("quote_items").select("id, area_id, parent_item_id, item_name, item_type, quantity, metadata, unit_price").eq("quote_id", id),
      (supabase.from("quotes") as any).select("labour_mode, labour_included").eq("id", id).maybeSingle(),
    ]);
    if (areaRes.error) throw areaRes.error;
    if (lineRes.error) throw lineRes.error;
    const missing = missingLabourFor(normalizeLabourMode(modeRes.data?.labour_mode), (areaRes.data || []) as any[], (lineRes.data || []) as any[], settings.default_install_labour_hours, !!modeRes.data?.labour_included);
    // Warning only (Johan 2026-10-13): never blocks save / send / PDF / print.
    warnMissingLabour(toast, missing, id, refresh);
    const areaNames = Object.fromEntries(((areaRes.data || []) as any[]).map((r) => [r.id, r.name]));
    if (draft === true) { draftMissing = markR0Quote((lineRes.data || []) as any[], areaNames); return true; }
    if (blockR0Quote((lineRes.data || []) as any[], toast, areaNames)) return false;
    return true;
  };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["quote-document", id] });
    qc.invalidateQueries({ queryKey: ["quote-document-items", id] });
    opts.onChanged?.();
  };

  /** Save draft: flush pending writes, check labour + R0, recompute totals. Never changes status. */
  const handleSave = async () => {
    const blocked = quoteSaveBlockedReason(id);
    if (blocked) {
      toast({ title: "Not saved", description: blocked, variant: "destructive" });
      return;
    }
    setBusy("save");
    try {
      await flush();
      await new Promise((r) => setTimeout(r, 250));
      // Missing prices never block a DRAFT save; a quote already sent/accepted stays blocked (the client can see it).
      const { data: st } = await supabase.from("quotes").select("status").eq("id", id).maybeSingle();
      if (!await checkLabour(String(st?.status || "draft").toLowerCase() === "draft")) return;
      const { data: lines, error: linesErr } = await supabase.from("quote_items").select("quantity, unit_price, parent_item_id").eq("quote_id", id);
      if (linesErr) throw linesErr;
      const sub = (lines || []).filter((l: any) => !l.parent_item_id).reduce((s: number, l: any) => s + Number(l.quantity || 0) * Number(l.unit_price || 0), 0);
      const { data: q } = await supabase.from("quotes").select("status, vat_rate, discount_type, discount_value, total").eq("id", id).maybeSingle();
      if ((lines || []).length === 0 && Number(q?.total) > 0) {
        throw new Error("The lines didn't load, so this save was stopped.");
      }
      const rate = Number(q?.vat_rate) || 0.15;
      const dType = q?.discount_type as string | null;
      const dVal = Number(q?.discount_value || 0);
      const disc = dType === "percentage" || dType === "percent" ? (sub * dVal) / 100 : dType === "fixed" ? dVal : 0;
      const money = quoteVatAndTotal(sub, disc, rate);
      const { error: upErr } = await supabase.from("quotes").update({
        subtotal: Math.round(sub * 100) / 100,
        vat_amount: money.vatAmount,
        total: money.total,
      }).eq("id", id);
      if (upErr) throw upErr;
      refresh();
      toast({ title: String(q?.status || "draft").toLowerCase() === "draft" ? "Saved as draft" : "Saved" });
      draftR0Toast(draftMissing, toast);
    } catch (e: any) {
      toast({ title: "Could not save", description: e.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const handleSend = async () => {
    setBusy("send");
    try {
      await flush();
      if (!await checkLabour()) return;
      await ensureQuoteReadyToSend(id);
      qc.invalidateQueries({ queryKey: ["quote-document", id] });
      qc.invalidateQueries({ queryKey: ["quotes"] });
      setSendOpen(true);
    } catch (e: any) {
      if (e instanceof QuoteUnitImagesError) { setMissingImages(e.missing); return; }
      toast({ title: "Could not prepare quote for sending", description: e.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const handlePdf = async (mode: "download" | "print" = "download") => {
    await flush();
    if (!await checkLabour()) return "Remember labour before generating the PDF.";
    // Internal warning only (never printed on the quote). Lists units still without a photo
    // and kicks off find-unit-photo in the background.
    try {
      const missing = await fetchMissingUnitImages(id);
      if (missing.length && pendingPdfMode !== mode) {
        setMissingImages(missing);
        setPendingPdfMode(mode);
        const modelKeys = missing.map((row) => row.itemNumber).filter((k): k is string => !!k);
        if (modelKeys.length) void import("@/lib/unitPhotoAuto").then((m) => m.autoFindUnitPhotos(modelKeys)).catch(() => {});
        return "These units need a photo. The list is on this screen only and is not printed on the quote. You can continue without photos.";
      }
      setPendingPdfMode(null);
    } catch { /* still allow the PDF if the check itself fails */ }
    setBusy("pdf");
    let abandoned = false;
    try {
      // The whole export is capped: if anything stalls, the user gets the "PDF failed" toast
      // instead of a spinner that never ends (Cape Estates Q-2026-0052/0053, 28 Oct).
      await withTimeout((async () => {
      // Mount the same off-screen client document the list's combined download uses.
      setClientPdf(true);
      const { blob, quoteNumber } = await renderClientQuotePdfBlob({
        quoteId: id,
        companyName: settings.company_name || "0800-BE-COOL",
        companyAddress: settings.physical_address,
        vatNumber: settings.vat_number,
        onWarning: (msg) => { if (!abandoned) toast({ title: "PDF made with a compromise", description: msg }); },
      });
      if (abandoned) return;
      if (mode === "print") {
        // Print = the same full PDF (quote + T&C pages), printed from a hidden frame (Johan 2026-10-12).
        logPdfActivity(id, "print");
        printPdfBlob(blob);
      } else {
        // All screens: open the finished PDF in the in-app viewer; its Download/Share buttons fire on a
        // fresh click, so browsers (esp. Safari / the preview frame) don't block the file after the long build.
        logPdfActivity(id, "download");
        setPdfView({ url: URL.createObjectURL(blob), fileName: `Quote-${quoteNumber}.pdf`, title: `Quote ${quoteNumber}` });
      }
      })(), 120000, "building the PDF");
    } catch (e: any) {
      abandoned = true;
      toast({ title: "PDF failed", description: e?.message, variant: "destructive" });
    } finally {
      setClientPdf(false);
      setBusy(null);
    }
  };

  const handlePrint = async () => { await handlePdf("print"); };

  const scrollToLabour = (areaId: string) => {
    setMissingLabour([]);
    window.setTimeout(() => document.getElementById(`area-labour-${areaId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
  };

  const portals: ReactNode = id ? (
    <>
      {clientPdf && <ClientQuotePdfRoot quoteId={id} />}
      {pdfView && (
        <QuotePdfViewer {...pdfView} busySave={busy === "save"} onBack={closePdfView}
          onSave={() => void handleSave()} onShare={() => { closePdfView(); void handleSend(); }} />
      )}
      <SendQuoteDialog open={sendOpen} onOpenChange={setSendOpen} quoteId={id} quoteNumber={quote?.quote_number || "Draft"} customerId={quote?.customer_id ?? null} customerName={customer.name || quote?.customer_name || "Customer"} />
      <MissingUnitImagesDialog
        lines={missingImages}
        allowContinue={!!pendingPdfMode}
        onContinue={() => { const mode = pendingPdfMode; setMissingImages([]); if (mode) void handlePdf(mode); }}
        onOpenChange={(open) => { if (!open) { setMissingImages([]); setPendingPdfMode(null); } }}
        onDone={async () => { setMissingImages(await fetchMissingUnitImages(id)); qc.invalidateQueries({ queryKey: ["quote-item-product-info"] }); }}
      />
      <Dialog open={missingLabour.length > 0} onOpenChange={(open) => { if (!open) setMissingLabour([]); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Labour missing</DialogTitle><DialogDescription>Add labour to every populated area before continuing.</DialogDescription></DialogHeader>
          <div className="space-y-1">
            {missingLabour.map((area) => <Button key={area.id} type="button" variant="ghost" className="w-full justify-start" onClick={() => scrollToLabour(area.id)}>{area.id === "job" ? "Job labour" : area.name}</Button>)}
          </div>
        </DialogContent>
      </Dialog>
    </>
  ) : null;

  return { quote, busy, checkLabour, handleSave, handleSend, handlePdf, handlePrint, scrollToLabour, portals };
}
