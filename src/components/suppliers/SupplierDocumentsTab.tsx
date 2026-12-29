import { useState, useRef, useCallback, useEffect } from "react";
import { runBundleCheckAfterImport } from "@/lib/bundleResolve";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Upload, FileText, Trash2, Loader2, ImagePlus, PackageX, FileSpreadsheet, Sparkles, ClipboardList } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import PDFExtractReviewModal from "./PDFExtractReviewModal";
import SupplierInfoReviewModal from "./SupplierInfoReviewModal";
import ImportPreviewModal, { type ImportReviewRecord } from "./ImportPreviewModal";
import type { ExtractedSupplierInfo } from "@/services/supplierInfoExtractor";
import type { ImportPreview, ParsedProduct } from "@/services/productImportParser";
import { cleanImportForSupplier, logImportAction } from "@/services/cleanImportPipeline";
import { normalizeBrand, guessBrandFromFileName, KNOWN_BRANDS } from "@/lib/brandNormalize";
import { buildProductDiff, applyProductDiff, type DiffImportRow } from "@/services/diffImportPipeline";

interface SupplierDocument {
  id: string;
  supplier_id: string;
  file_name: string;
  storage_path: string;
  file_type: string | null;
  created_at: string;
}

interface LiveBook {
  id: string;
  brand: string | null;
  category: string | null;
  page_count: number | null;
  file_name: string;
  file_url: string | null;
  created_at: string;
}

const CATEGORY_OPTIONS = [
  { value: "aircon", label: "Aircon" },
  { value: "heat_pump", label: "Heat pump" },
  { value: "solar", label: "Solar" },
  { value: "other", label: "Other" },
];
const categoryLabel = (c?: string | null) => CATEGORY_OPTIONS.find((o) => o.value === c)?.label || "Aircon";

interface SupplierDocumentsTabProps {
  supplierId: string;
  supplierName?: string;
  /** When opened from an upload button: scroll the price-list upload card into view. */
  focusUpload?: boolean;
}

const SupplierDocumentsTab = ({ supplierId, supplierName, focusUpload = false }: SupplierDocumentsTabProps) => {
  const uploadAreaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusUpload) return;
    // Wait for the sheet slide-in + tab content to mount before scrolling.
    const t = window.setTimeout(() => {
      uploadAreaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
    return () => window.clearTimeout(t);
  }, [focusUpload, supplierId]);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const priceListInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const importFileRef = useRef<File | null>(null);
  const storedUploadIdRef = useRef<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);
  const [askPriceListDoc, setAskPriceListDoc] = useState<SupplierDocument | null>(null);
  const [processingPriceList, setProcessingPriceList] = useState(false);
  const [priceListProgress, setPriceListProgress] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [extractedData, setExtractedData] = useState<Record<string, string> | null>(null);
  const [showDeleteCatalog, setShowDeleteCatalog] = useState(false);
  const [deletingCatalog, setDeletingCatalog] = useState(false);
  const [showReplaceConfirm, setShowReplaceConfirm] = useState(false);
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);
  const [uploadBrand, setUploadBrand] = useState("");
  const [uploadCategory, setUploadCategory] = useState("aircon");
  const [showNewBrand, setShowNewBrand] = useState(false);
  const [showDeleteProducts, setShowDeleteProducts] = useState(false);
  const [deletingProducts, setDeletingProducts] = useState(false);
  const [productDeleteMode, setProductDeleteMode] = useState<"archive" | "delete">("archive");
  const [supplierInfoExtracted, setSupplierInfoExtracted] = useState<ExtractedSupplierInfo | null>(null);

  // AI Import state
  const [importAnalysing, setImportAnalysing] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importPageImages, setImportPageImages] = useState<(string | null)[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importConfirming, setImportConfirming] = useState(false);

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ["supplier-documents", supplierId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("supplier_documents") as any)
        .select("*")
        .eq("supplier_id", supplierId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as SupplierDocument[];
    },
  });

  // Check if this supplier already has Visual Catalog pages
  const { data: catalogInfo = { count: 0, uploadedAt: null, pdfFilename: null } } = useQuery({
    queryKey: ["supplier-catalog-pages", supplierId],
    queryFn: async () => {
      const { data, count, error } = await (supabase.from("supplier_pdf_pages") as any)
        .select("uploaded_at, pdf_filename", { count: "exact" })
        .eq("supplier_id", supplierId)
        .order("page_number", { ascending: true })
        .limit(1);
      if (error) return { count: 0, uploadedAt: null, pdfFilename: null };
      return {
        count: count || 0,
        uploadedAt: data?.[0]?.uploaded_at || null,
        pdfFilename: data?.[0]?.pdf_filename || null,
      };
    },
  });
  const catalogPageCount = catalogInfo.count;

  // Live price books for this supplier (one per brand) — one AI Import button each.
  const { data: liveBooks = [] } = useQuery({
    queryKey: ["supplier-live-books", supplierId],
    queryFn: async () => {
      const { data } = await (supabase.from("pdf_uploads") as any)
        .select("id, brand, category, page_count, file_name, file_url, created_at").eq("supplier_id", supplierId).eq("is_active", true)
        .or("price_list_type.is.null,price_list_type.neq.in_house")
        .order("created_at", { ascending: false });
      return (data || []) as LiveBook[];
    },
  });

  // Active products imported from each live book (status: Imported N / Not imported yet).
  const { data: bookProductCounts = {} } = useQuery({
    queryKey: ["supplier-book-product-counts", supplierId, liveBooks.map((b) => b.id).join(",")],
    enabled: liveBooks.length > 0,
    queryFn: async () => {
      const out: Record<string, number> = {};
      await Promise.all(liveBooks.map(async (b) => {
        const { count } = await (supabase.from("supplier_products") as any)
          .select("id", { count: "exact", head: true }).eq("pdf_upload_id", b.id).eq("is_active", true);
        out[b.id] = count || 0;
      }));
      return out;
    },
  });

  // Count active products for this supplier
  const { data: activeProductCount = 0 } = useQuery({
    queryKey: ["supplier-active-product-count", supplierId],
    queryFn: async () => {
      const { count, error } = await (supabase.from("supplier_products") as any)
        .select("*", { count: "exact", head: true })
        .eq("supplier_id", supplierId)
        .or("archived.is.null,archived.eq.false");
      if (error) throw error;
      return count || 0;
    },
  });

  // Import audit log
  const { data: importHistory = [] } = useQuery({
    queryKey: ["import-audit-log", supplierId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("import_audit_log") as any)
        .select("*")
        .eq("supplier_id", supplierId)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) return [];
      return data || [];
    },
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["supplier-active-product-count", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["supplier-product-count", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["supplier-product-counts"] });
    queryClient.invalidateQueries({ queryKey: ["admin-suppliers-list"] });
    queryClient.invalidateQueries({ queryKey: ["supplier-products"] });
    queryClient.invalidateQueries({ queryKey: ["supplier-pdf-brands", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["supplier-live-books", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["supplier-book-product-counts", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["pdf-uploads-manager"] });
    queryClient.invalidateQueries({ queryKey: ["consumable-products"] });
    queryClient.invalidateQueries({ queryKey: ["supplier-catalog-pages", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["import-audit-log", supplierId] });
    queryClient.invalidateQueries({ queryKey: ["quote-builder-products"] });
    queryClient.invalidateQueries({ queryKey: ["product-category-counts"] });
    queryClient.invalidateQueries({ queryKey: ["supplier-products-all"] });
    queryClient.invalidateQueries({ queryKey: ["visual-panel-suppliers"] });
    queryClient.invalidateQueries({ queryKey: ["visual-panel-pages"] });
    queryClient.invalidateQueries({ queryKey: ["visual-catalog-suppliers"] });
    queryClient.invalidateQueries({ queryKey: ["visual-catalog-pages"] });
  };

  const deleteAllProducts = async (mode: "archive" | "delete") => {
    setDeletingProducts(true);
    try {
      if (mode === "delete") {
        await cleanImportForSupplier(supplierId);
        await logImportAction({ supplierId, action: "clean_purge", productsDeleted: activeProductCount });
      } else {
        const { error } = await (supabase.from("supplier_products") as any)
          .update({ archived: true })
          .eq("supplier_id", supplierId)
          .or("archived.is.null,archived.eq.false");
        if (error) throw error;
      }
      invalidateAll();
      toast({ title: mode === "delete" ? "All products archived and price lists deactivated" : "All products archived" });
    } catch (err: any) {
      toast({ title: "Failed", description: err.message, variant: "destructive" });
    } finally {
      setDeletingProducts(false);
      setShowDeleteProducts(false);
    }
  };

  const deleteCatalogPages = async () => {
    setDeletingCatalog(true);
    try {
      // Legacy rows may key supplier_id by the supplier's text NAME instead of UUID.
      const aliases = new Set<string>([supplierId]);
      let rawName = supplierName;
      if (!rawName) {
        const { data: sRow } = await supabase.from("suppliers").select("name").eq("id", supplierId).maybeSingle();
        rawName = (sRow as any)?.name;
      }
      if (rawName) {
        aliases.add(String(rawName));
        const trimmed = String(rawName).trim();
        if (trimmed) aliases.add(trimmed);
      }
      const aliasArr = Array.from(aliases);

      const { data: pages } = await (supabase.from("supplier_pdf_pages") as any)
        .select("page_image_url, pdf_filename, pdf_storage_path")
        .in("supplier_id", aliasArr);

      if (pages && pages.length > 0) {
        const imagePaths = pages
          .map((p: any) => {
            const url = p.page_image_url || "";
            const match = url.match(/supplier-pdf-pages\/(.+)$/);
            return match ? match[1] : null;
          })
          .filter(Boolean);

        if (imagePaths.length > 0) {
          await supabase.storage.from("supplier-pdf-pages").remove(imagePaths);
        }

        const filename = pages[0]?.pdf_filename;
        if (filename) {
          await supabase.storage.from("supplier-pdfs").remove([`${supplierId}/${filename}`]);
        }
      }

      await (supabase.from("supplier_pdf_pages") as any).delete().in("supplier_id", aliasArr);
      invalidateAll();
      toast({ title: "PDF catalog deleted", description: `${pages?.length || 0} pages removed.` });
    } catch (err: any) {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    } finally {
      setDeletingCatalog(false);
      setShowDeleteCatalog(false);
    }
  };

  const extractTextFromPDF = async (file: File): Promise<string> => {
    const pdfjsLib = await import("pdfjs-dist");
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let text = "";
    const maxPages = Math.min(pdf.numPages, 10);
    for (let i = 1; i <= maxPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((item: any) => item.str).join(" ") + "\n";
    }
    return text;
  };

  const parseExtractedInfo = (text: string): Record<string, string> => {
    const result: Record<string, string> = {};
    const phoneMatch = text.match(/(?:\+27|0)\s*\d{2}\s*\d{3}\s*\d{4}/g);
    if (phoneMatch) result.phone = phoneMatch[0].replace(/\s/g, "");
    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
    if (emailMatch) result.email = emailMatch[0];
    const vatMatch = text.match(/(?:VAT|vat)\s*(?:No\.?|Number|#)?\s*:?\s*(\d{10})/i);
    if (vatMatch) result.vat_number = vatMatch[1];
    const regMatch = text.match(/(?:Reg|Registration|CK)\s*(?:No\.?|Number|#)?\s*:?\s*([\d/]+)/i);
    if (regMatch) result.registration_number = regMatch[1];
    const webMatch = text.match(/(?:www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi);
    if (webMatch) result.website = webMatch[0];
    return result;
  };

  /** Brands already on this supplier's price lists (for the brand picker). */
  const { data: supplierBrands = [] } = useQuery({
    queryKey: ["supplier-pdf-brands", supplierId],
    enabled: !!supplierId,
    queryFn: async () => {
      const { data } = await (supabase.from("pdf_uploads") as any).select("brand").eq("supplier_id", supplierId);
      return Array.from(new Set(((data || []) as any[]).map((r) => r.brand).filter(Boolean))) as string[];
    },
  });

  /** Handle replace confirmation */
  const handlePriceListInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      toast({ title: "Only PDF files supported", variant: "destructive" });
      if (priceListInputRef.current) priceListInputRef.current.value = "";
      return;
    }
    // File picked inside the Add/Replace dialog: keep the chosen brand, else guess from the file name.
    setUploadBrand((cur) => cur || guessBrandFromFileName(file.name, supplierBrands) || "");
    setPendingReplaceFile(file);
    setShowReplaceConfirm(true);
  }, [toast, supplierBrands]);

  /** Process a PDF into page images for the Visual Catalog.
   * Only replaces this supplier's OLD PAGE IMAGES — this flow is purely for
   * the visual-catalog viewer and must never touch supplier_products. It used
   * to call cleanImportForSupplier() (full hard-delete of the product catalog)
   * even though it doesn't import any products; see
   * docs/pricing-and-import-architecture-findings.md. */
  const processUpload = useCallback(async (file: File, brandIn: string, category: string) => {
    // "No brand" is only a display label for legacy books with brand NULL — map it back so replace targets them.
    const brand = String(brandIn ?? "").trim().toLowerCase() === "no brand" ? null : normalizeBrand(brandIn);
    setProcessingPriceList(true);
    setPriceListProgress("Removing old pages...");

    try {
      // ── Replace only the old PDF page images (not products) ──
      // Legacy rows may key supplier_id by the supplier's text NAME instead of UUID.
      const aliases = new Set<string>([supplierId]);
      let rawName = supplierName;
      if (!rawName) {
        const { data: sRow } = await supabase.from("suppliers").select("name").eq("id", supplierId).maybeSingle();
        rawName = (sRow as any)?.name;
      }
      if (rawName) {
        aliases.add(String(rawName)); // exact (may have trailing space)
        const trimmed = String(rawName).trim();
        if (trimmed) aliases.add(trimmed);
      }
      const aliasArr = Array.from(aliases);

      // Brand-scoped: only this supplier's pages for the SAME brand are replaced
      // (e.g. a Comfee list never touches the Samsung pages).
      let oldPagesQ = (supabase.from("supplier_pdf_pages" as any) as any)
        .select("page_image_url")
        .in("supplier_id", aliasArr);
      oldPagesQ = brand ? oldPagesQ.eq("brand", brand) : oldPagesQ.is("brand", null);
      const { data: oldPages } = await oldPagesQ;
      if (oldPages && oldPages.length > 0) {
        const imagePaths = oldPages
          .map((p: any) => {
            const url = p.page_image_url || "";
            const match = url.match(/supplier-pdf-pages\/(.+)$/);
            return match ? match[1] : null;
          })
          .filter(Boolean) as string[];
        if (imagePaths.length > 0) {
          await supabase.storage.from("supplier-pdf-pages").remove(imagePaths);
        }
      }
      {
        let delQ = (supabase.from("supplier_pdf_pages" as any) as any).delete().in("supplier_id", aliasArr);
        delQ = brand ? delQ.eq("brand", brand) : delQ.is("brand", null);
        await delQ;
      }

      // ── Process the new PDF ──
      setPriceListProgress("Loading PDF...");
      const pdfjsLib = await import("pdfjs-dist");
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;

      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const totalPages = pdf.numPages;

      // ── Create the new pdf_uploads book row FIRST (inactive until pages are stored) ──
      const safeNameForPath = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const bookStoragePath = `${supplierId}/${safeNameForPath}`;
      const { data: bookRow, error: bookErr } = await (supabase.from("pdf_uploads") as any)
        .insert({
          supplier_id: supplierId,
          file_name: file.name,
          file_path: bookStoragePath,
          storage_path: bookStoragePath,
          page_count: totalPages,
          status: "uploaded",
          is_active: false,
          brand,
          category: category || "aircon",
        })
        .select("id")
        .single();
      if (bookErr || !bookRow?.id) {
        throw new Error(`Could not create the price book record: ${bookErr?.message || "unknown error"}`);
      }
      const newUploadId: string = bookRow.id;

      setPriceListProgress(`Processing ${totalPages} pages...`);

      // Source PDF public URL is deterministic; store it on each page row at insert
      // time (a later UPDATE is silently blocked while the book is inactive).
      const sourcePdfUrl = supabase.storage.from("supplier-pdfs").getPublicUrl(`${supplierId}/${file.name}`).data?.publicUrl || null;

      const SCALE = 1.5;
      const batchRows: any[] = [];

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        setPriceListProgress(`Rendering page ${pageNum} of ${totalPages}...`);

        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: SCALE });

        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d")!;
        await page.render({ canvasContext: ctx, viewport }).promise;

        const blob: Blob = await new Promise((resolve) =>
          canvas.toBlob((b) => resolve(b!), "image/jpeg", 0.85)
        );

        const storagePath = `${supplierId}/${file.name}/page_${pageNum}.jpg`;
        const { error: uploadErr } = await supabase.storage
          .from("supplier-pdf-pages")
          .upload(storagePath, blob, { upsert: true, contentType: "image/jpeg" });

        if (uploadErr) {
          console.error(`[PriceList] Failed to upload page ${pageNum}:`, uploadErr);
          continue;
        }

        const { data: urlData } = supabase.storage.from("supplier-pdf-pages").getPublicUrl(storagePath);

        batchRows.push({
          supplier_id: supplierId,
          pdf_upload_id: newUploadId,
          pdf_filename: file.name,
          brand,
          page_number: pageNum,
          page_image_url: urlData.publicUrl,
          pdf_storage_path: sourcePdfUrl,
        });

        if (batchRows.length >= 10) {
          await (supabase.from("supplier_pdf_pages") as any).insert(batchRows.splice(0, 10));
        }

        canvas.width = 0;
        canvas.height = 0;
      }

      if (batchRows.length > 0) {
        await (supabase.from("supplier_pdf_pages") as any).insert(batchRows);
      }

      // Upload the source PDF
      const pdfStoragePath = `${supplierId}/${file.name}`;
      const { error: pdfUpErr } = await supabase.storage.from("supplier-pdfs").upload(pdfStoragePath, file, { upsert: true, contentType: "application/pdf" });
      if (pdfUpErr) throw new Error(`Could not store the PDF file: ${pdfUpErr.message}`);
      const { data: pdfUrlData } = supabase.storage.from("supplier-pdfs").getPublicUrl(pdfStoragePath);
      if (pdfUrlData?.publicUrl) {
        await (supabase.from("supplier_pdf_pages") as any)
          .update({ pdf_storage_path: pdfUrlData.publicUrl })
          .eq("pdf_upload_id", newUploadId);
      }

      // ── Cleanup OTHER uploads of this supplier, then activate the new one ──
      // Order matters: deactivate/archive old books first (never the new id),
      // then flip the new book active so it can never end up archived.
      {
        // Same supplier + same brand only; other brands' lists stay active.
        let archQ = (supabase.from("pdf_uploads") as any)
          .update({ is_active: false, status: "archived" })
          .eq("supplier_id", supplierId)
          .neq("id", newUploadId)
          .or("price_list_type.is.null,price_list_type.neq.in_house"); // in-house extras book stays live
        archQ = brand ? archQ.eq("brand", brand) : archQ.is("brand", null);
        await archQ;
      }
      await (supabase.from("pdf_uploads") as any)
        .update({ is_active: true, status: "parsed", activated_at: new Date().toISOString() })
        .eq("id", newUploadId);

      invalidateAll();
      toast({ title: `Uploaded ${file.name}, ${totalPages} pages. Now run AI Import.` });

      // Auto-extract supplier contact info
      try {
        const { extractSupplierInfoFromPDF } = await import("@/services/supplierInfoExtractor");
        const info = await extractSupplierInfoFromPDF(file);
        const hasInfo = info.allEmails.length > 0 || info.allPhones.length > 0 ||
          info.vatNumber || info.website || info.departments.length > 0 || info.locations.length > 0;
        if (hasInfo) setSupplierInfoExtracted(info);
      } catch (extractErr) {
        console.warn("[PriceList] Contact extraction failed:", extractErr);
      }
    } catch (err: any) {
      console.error("[PriceList] Processing failed:", err);
      toast({ title: "Price list processing failed", description: err.message, variant: "destructive" });
    } finally {
      setProcessingPriceList(false);
      setPriceListProgress("");
      if (priceListInputRef.current) priceListInputRef.current.value = "";
    }
  }, [supplierId, queryClient, toast]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);

    try {
      const path = `${supplierId}/${Date.now()}_${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from("supplier-documents")
        .upload(path, file);
      if (uploadError) throw uploadError;

      const { error: dbError } = await (supabase.from("supplier_documents") as any).insert({
        supplier_id: supplierId,
        file_name: file.name,
        storage_path: path,
        file_type: file.type,
      });
      if (dbError) throw dbError;

      queryClient.invalidateQueries({ queryKey: ["supplier-documents", supplierId] });
      toast({ title: "Document uploaded" });
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".pdf") && /price|list/.test(lower)) {
        setAskPriceListDoc({ id: "new", supplier_id: supplierId, file_name: file.name, storage_path: path, file_type: file.type, created_at: new Date().toISOString() } as any);
        return;
      }

      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        try {
          const text = await extractTextFromPDF(file);
          const info = parseExtractedInfo(text);
          if (Object.keys(info).length > 0) {
            setExtractedData(info);
          }
        } catch (parseErr) {
          console.warn("PDF parse failed:", parseErr);
        }
      }
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (doc: SupplierDocument) => {
      await supabase.storage.from("supplier-documents").remove([doc.storage_path]);
      const { error } = await (supabase.from("supplier_documents") as any).delete().eq("id", doc.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supplier-documents", supplierId] });
      toast({ title: "Document deleted" });
      setDeleteId(null);
    },
  });

  const deleteDoc = documents.find((d) => d.id === deleteId);

  // ── AI Import Handler — safe diff-based import (archives missing products,
  // never hard-deletes) — see docs/pricing-and-import-architecture-findings.md ──
  const handleImportFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    const isCsv = file.name.toLowerCase().endsWith(".csv");
    if (!isPdf && !isCsv) {
      toast({ title: "Only PDF or CSV files supported", variant: "destructive" });
      if (importInputRef.current) importInputRef.current.value = "";
      return;
    }

    // Diff-based import safely merges with any existing catalog (new/updated
    // rows are upserted, missing rows are archived) — no destructive purge
    // confirmation needed regardless of how many products already exist.
    runImportAnalysis(file);
    if (importInputRef.current) importInputRef.current.value = "";
  }, [toast]);

  const runImportAnalysis = useCallback(async (file: File) => {
    setImportAnalysing(true);
    setImportFileName(file.name);
    importFileRef.current = file;
    try {
      const { parseImportFile } = await import("@/services/productImportParser");
      storedUploadIdRef.current = null;
      setImportPageImages([]);
      const preview = await parseImportFile(file, supplierId);
      setImportPreview(await withDiffSummary(preview));
    } catch (err: any) {
      toast({ title: "Analysis failed", description: err.message, variant: "destructive" });
    } finally {
      setImportAnalysing(false);
    }
  }, [supplierId, toast]);

  /** Read-only: how the preview compares with the live catalogue (nothing written). */
  const withDiffSummary = useCallback(async (preview: ImportPreview): Promise<ImportPreview> => {
    try {
      const rows = preview.products
        .filter((p) => p.model_number && p.model_number.trim().length >= 2)
        .map((p) => ({ product_code: p.model_number, description: p.description || "", category: p.category || "General", cost_price: p.cost_price }));
      const diff = await buildProductDiff(supplierId, rows as DiffImportRow[]);
      const n = (a: string) => diff.filter((d) => d.action === a).length;
      const newCount = n("new"), updated = n("update") + n("restore"), unchanged = n("unchanged");
      return { ...preview, diffSummary: { new: newCount, updated, unchanged, skipped: preview.products.length - newCount - updated - unchanged } };
    } catch { return preview; }
  }, [supplierId]);

  /** AI Import from the stored pages of this supplier's active upload. */
  const runStoredPagesImport = useCallback(async (uploadId?: string) => {
    setImportAnalysing(true);
    try {
      // One live book per supplier+brand: import the chosen brand's book (or the newest live one).
      let upQ = (supabase.from("pdf_uploads") as any)
        .select("id, file_name").eq("supplier_id", supplierId).eq("is_active", true);
      if (uploadId) upQ = upQ.eq("id", uploadId);
      const { data: up } = await upQ.order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!up?.id) throw new Error("No active uploaded price list. Upload one first.");
      const { data: pages, error } = await (supabase.from("supplier_pdf_pages") as any)
        .select("page_number, page_image_url, pdf_storage_path, pdf_filename")
        .eq("pdf_upload_id", up.id).order("page_number");
      if (error) throw error;
      if (!pages?.length) throw new Error("The active upload has no stored pages.");
      // Fallback: older uploads may lack pdf_storage_path (the update ran while the
      // book was still inactive and RLS hid the rows). The source PDF sits at a
      // fixed path in supplier-pdfs, so derive it.
      const srcName = pages[0].pdf_filename || up.file_name;
      const pdfUrl = pages.find((p: any) => p.pdf_storage_path)?.pdf_storage_path
        || (srcName ? supabase.storage.from("supplier-pdfs").getPublicUrl(`${supplierId}/${srcName}`).data?.publicUrl : null);
      if (!pdfUrl) throw new Error("The stored PDF file is missing.");
      const pdfRes = await fetch(pdfUrl);
      if (!pdfRes.ok) throw new Error("The stored PDF file is missing. Please upload the price list again.");
      const blob = await pdfRes.blob();
      const name = pages[0].pdf_filename || up.file_name || "price-list.pdf";
      const file = new File([blob], name, { type: "application/pdf" });
      const images: (string | null)[] = [];
      for (const p of pages) images[p.page_number - 1] = p.page_image_url || null;
      setImportPageImages(images);
      setImportFileName(name);
      importFileRef.current = file;
      storedUploadIdRef.current = up.id;
      const { parseImportFile } = await import("@/services/productImportParser");
      const preview = await parseImportFile(file, supplierId, undefined, undefined, images);
      setImportPreview(await withDiffSummary(preview));
    } catch (err: any) {
      toast({ title: "AI Import failed", description: err.message, variant: "destructive" });
    } finally {
      setImportAnalysing(false);
    }
  }, [supplierId, toast, withDiffSummary]);

  const handleImportConfirm = useCallback(async (products: ParsedProduct[], isFullCatalogue: boolean = true, review?: ImportReviewRecord) => {
    setImportConfirming(true);
    try {
      const file = importFileRef.current;

      // Safe diff-based import: matches by product_code, upserts new/changed
      // rows, and archives (never hard-deletes) rows missing from this file.
      const rows: DiffImportRow[] = products.map((p) => ({
        product_code: p.model_number,
        description: p.description || "",
        category: p.category || "General",
        cost_price: p.cost_price,
        pipe_size: p.pipe_size || null,
        btu_rating: p.btu_rating ?? null,
        refrigerant_type: p.refrigerant_type || null,
        is_price_on_request: (p.raw_price ?? p.cost_price) <= 0,
        short_name: p.short_name || null,
        brand: p.brand || null,
        product_category: p.product_category || p.category || undefined,
        sold_in_length: p.sold_in_length || false,
        unit_length: p.unit_length ?? null,
        price_per_metre: p.price_per_metre ?? null,
        list_price_raw: p.price_excl_vat ?? p.raw_price ?? null,
        supplier_discount_percent: p.supplier_discount_percent ?? 0,
        import_flags: (p.flags || []).filter((f) => /^model_code_|^description_garbled/.test(f)),
      })).filter((r) => r.product_code && r.product_code.trim().length >= 2);

      const diffRows = await buildProductDiff(supplierId, rows);
      const { imported, updated, archived, unchanged, errors, firstError } = await applyProductDiff({
        supplierId,
        supplierName: supplierName || "",
        diffRows,
        defaultMarkupPercent: products[0]?.default_markup_percent || 30,
        fileName: file?.name || "AI Import",
        isFullCatalogue,
        pdfUploadId: storedUploadIdRef.current,
        reviewGatePassed: true, // reached only after ImportPreviewModal's enforced review
      });

      // Record the review decisions (who, when, choices) — non-fatal.
      try {
        await (supabase.from("import_audit_log") as any).insert({
          supplier_id: supplierId,
          action: "ai_import_review",
          products_imported: imported + updated,
          file_name: file?.name || "AI Import",
          import_settings: { review, result: { imported, updated, archived, unchanged, errors }, pdf_upload_id: storedUploadIdRef.current, is_full_catalogue: isFullCatalogue },
        });
      } catch (e) { console.warn("[Import] review audit failed (non-fatal):", e); }

      if (imported === 0 && updated === 0 && archived === 0 && errors > 0) {
        throw new Error(firstError || "Import pipeline failed");
      }

      void runBundleCheckAfterImport();
      invalidateAll();
      toast({
        title: `${imported} inserted · ${updated} updated · ${archived} archived · ${unchanged} unchanged`,
        description: `${supplierName || "Supplier"} catalog updated. Archiving is limited to the brands in this file.${errors > 0 ? ` ${errors} failed — ${firstError.substring(0, 100)}` : ""}`,
        variant: errors > 0 ? "destructive" : undefined,
      });
      setImportPreview(null);

      // ── Auto-extract supplier contact info from PDF ──
      if (file && file.name.toLowerCase().endsWith(".pdf")) {
        try {
          const { extractSupplierInfoFromPDF } = await import("@/services/supplierInfoExtractor");
          const info = await extractSupplierInfoFromPDF(file);
          const hasInfo = info.allEmails.length > 0 || info.allPhones.length > 0 ||
            info.vatNumber || info.website || info.departments.length > 0 || info.locations.length > 0;
          if (hasInfo) {
            console.log("[Import] Supplier info extracted, showing review modal");
            setSupplierInfoExtracted(info);
          }
        } catch (extractErr) {
          console.warn("[Import] Supplier info extraction failed (non-fatal):", extractErr);
        }
      }
    } catch (err: any) {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    } finally {
      setImportConfirming(false);
    }
  }, [supplierId, supplierName, importFileName, queryClient, toast]);

  const handleClearAndReupload = async () => {
    setDeletingProducts(true);
    try {
      const purgeResult = await cleanImportForSupplier(supplierId);
      await logImportAction({
        supplierId,
        action: "clean_purge",
        productsDeleted: purgeResult.deletedProducts,
        pdfsDeleted: purgeResult.deletedPdfs,
      });
      invalidateAll();
      toast({ title: "Products archived & price lists deactivated", description: "Existing quotes are not changed. Upload a new price list below." });
      setTimeout(() => priceListInputRef.current?.click(), 300);
    } catch (err: any) {
      toast({ title: "Clear failed", description: err.message, variant: "destructive" });
    } finally {
      setDeletingProducts(false);
    }
  };

  // One row per brand: live books first, then brands uploaded before but not live now.
  const priceRows: { brand: string; category: string; book: LiveBook | null; products: number }[] = [];
  for (const b of liveBooks) {
    const brand = b.brand || "No brand";
    if (priceRows.some((r) => r.brand.toLowerCase() === brand.toLowerCase())) continue;
    priceRows.push({ brand, category: b.category || "aircon", book: b, products: bookProductCounts[b.id] || 0 });
  }
  for (const brand of supplierBrands) {
    if (priceRows.some((r) => r.brand.toLowerCase() === brand.toLowerCase())) continue;
    priceRows.push({ brand, category: "aircon", book: null, products: 0 });
  }

  /** Turn an already-uploaded "Other documents" PDF into a price list (no re-upload). */
  const isPdfDoc = (d: { file_name: string; file_type?: string | null }) =>
    (d.file_type || "").includes("pdf") || d.file_name.toLowerCase().endsWith(".pdf");
  const startDocAsPriceList = async (doc: SupplierDocument) => {
    setLoadingDocId(doc.id);
    try {
      const { data, error } = await supabase.storage.from("supplier-documents").download(doc.storage_path);
      if (error || !data) throw error || new Error("File not found");
      const file = new File([data], doc.file_name, { type: "application/pdf" });
      setUploadBrand(guessBrandFromFileName(doc.file_name, supplierBrands) || "");
      setUploadCategory("aircon");
      setShowNewBrand(false);
      setPendingReplaceFile(file);
      setShowReplaceConfirm(true);
    } catch (err: any) {
      toast({ title: "Could not open the file", description: err?.message, variant: "destructive" });
    } finally {
      setLoadingDocId(null);
    }
  };

  const openAddPriceList = (brand: string, category?: string | null) => {
    setUploadBrand(brand);
    setUploadCategory(category || "aircon");
    setPendingReplaceFile(null);
    setShowNewBrand(false);
    setShowReplaceConfirm(true);
  };

  const viewBook = async (b: LiveBook) => {
    let url = b.file_url;
    if (!url) {
      const { data } = await (supabase.from("supplier_pdf_pages") as any)
        .select("pdf_storage_path, page_image_url").eq("pdf_upload_id", b.id).order("page_number").limit(1).maybeSingle();
      url = data?.pdf_storage_path || data?.page_image_url || null;
    }
    if (url) window.open(url, "_blank", "noopener");
    else navigate(`/admin/pdf-documents?supplier=${supplierId}`);
  };

  return (
    <div className="space-y-3 mt-2">
      {/* Price lists: one row per brand (Johan 20 Oct 12:07). */}
      <input ref={priceListInputRef} type="file" accept=".pdf" className="hidden" onChange={handlePriceListInputChange} />
      <Card ref={uploadAreaRef} className="scroll-mt-4" data-testid="price-lists-card">
        <CardContent className="p-3">
          <div className="flex items-center justify-between mb-1">
            <p className="text-base font-semibold">Price lists</p>
            <span className="text-xs text-muted-foreground">{priceRows.length} brand{priceRows.length === 1 ? "" : "s"}</span>
          </div>
          <p className="text-xs text-muted-foreground mb-1">Upload supplier price lists here. They get read into the quote catalogue.</p>
          {processingPriceList && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 py-1"><Loader2 className="h-3 w-3 animate-spin" />{priceListProgress || "Processing..."}</p>
          )}
          {priceRows.length === 0 && !processingPriceList && (
            <p className="text-sm text-muted-foreground py-2">No price lists yet. Add one below.</p>
          )}
          {priceRows.map((r) => (
            <div key={r.brand} className="border-t first:border-t-0 py-2.5 space-y-1.5" data-testid="price-list-row">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold truncate">{r.brand}</span>
                {!r.book ? (
                  <Badge variant="secondary" className="text-xs shrink-0">Not uploaded</Badge>
                ) : r.products > 0 ? (
                  <Badge className="text-xs shrink-0 bg-green-100 text-green-800 hover:bg-green-100">Imported · {r.products} products</Badge>
                ) : (
                  <Badge className="text-xs shrink-0 bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-100 dark:hover:bg-amber-500/20">Not imported yet</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground break-words">
                {r.book
                  ? `${categoryLabel(r.book.category)} · ${r.book.page_count || 0} page${r.book.page_count === 1 ? "" : "s"} · uploaded ${new Date(r.book.created_at).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })} · ${r.book.file_name}`
                  : `${categoryLabel(r.category)} · no price list yet`}
              </p>
              <div className="flex gap-1.5 flex-wrap">
                {r.book ? (
                  <>
                    <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => viewBook(r.book!)}>View</Button>
                    <Button size="sm" variant="outline" className="text-xs h-8" disabled={processingPriceList} onClick={() => openAddPriceList(r.brand, r.book!.category)}>Replace</Button>
                    <Button size="sm" variant={r.products > 0 ? "outline" : "default"} className="text-xs h-8" disabled={importAnalysing} onClick={() => runStoredPagesImport(r.book!.id)} data-testid="import-brand">
                      {importAnalysing ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : null}{r.products > 0 ? "Re-import" : "Import products"}
                    </Button>
                  </>
                ) : (
                  <Button size="sm" className="text-xs h-8" disabled={processingPriceList} onClick={() => openAddPriceList(r.brand, r.category)}>Upload PDF</Button>
                )}
              </div>
            </div>
          ))}
          <button type="button" onClick={() => openAddPriceList("", "aircon")} disabled={processingPriceList}
            className="mt-2 w-full rounded-md border border-dashed border-primary text-primary text-sm font-semibold py-2 hover:bg-primary/5 disabled:opacity-50">
            + Add price list
            <span className="block text-caption font-normal text-muted-foreground">PDF, pick brand, we import the prices</span>
          </button>
        </CardContent>
      </Card>

      {activeProductCount > 0 && catalogPageCount === 0 && (
        <Card className="border-dashed border-destructive/30 bg-destructive/5">
          <CardContent className="p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium flex items-center gap-1.5 text-destructive">
                  <PackageX className="h-4 w-4 shrink-0" />
                  {activeProductCount} orphaned products
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Products exist without a PDF catalog.
                </p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { setProductDeleteMode("archive"); setShowDeleteProducts(true); }}
                  disabled={deletingProducts}
                  className="text-xs"
                >
                  Archive All
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => { setProductDeleteMode("delete"); setShowDeleteProducts(true); }}
                  disabled={deletingProducts}
                  className="text-xs"
                >
                  <Trash2 className="h-3 w-3 mr-1" />
                  Delete All
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Import History */}
      {importHistory.length > 0 && (
        <Card>
          <CardContent className="p-3">
            <p className="text-body font-semibold mb-2 inline-flex items-center gap-1.5"><ClipboardList className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />Import History</p>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {importHistory.map((entry: any) => (
                <div key={entry.id} className="flex items-center justify-between text-xs py-1 border-b last:border-b-0">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">
                      {new Date(entry.created_at).toLocaleDateString()}{" "}
                      {new Date(entry.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                    </span>
                    <Badge variant={entry.action === "clean_purge" ? "destructive" : "default"} className="text-xs px-1.5 py-0">
                      {entry.action === "clean_purge" ? "Purge" : entry.action === "pdf_import" ? "PDF Import" : "CSV Import"}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3 text-muted-foreground">
                    {entry.file_name && <span className="truncate max-w-[120px]">{entry.file_name}</span>}
                    {entry.products_deleted > 0 && <span className="text-destructive">-{entry.products_deleted}</span>}
                    {entry.products_imported > 0 && <span className="text-green-600">+{entry.products_imported}</span>}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Other documents (spec sheets, certificates) */}
      <div className="rounded-lg border p-3 space-y-2">
      <div className="flex justify-between items-center">
        <p className="text-sm font-semibold">Other documents <span className="font-normal text-muted-foreground">· {documents.length}</span></p>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
            className="hidden"
            onChange={handleUpload}
          />
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Upload className="h-3 w-3 mr-1" />}
            Upload document
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">For brochures, certificates and spec sheets. Not imported. Price lists go above.</p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : documents.length === 0 ? (
        <p className="text-xs text-muted-foreground">Spec sheets, certificates and other files.</p>
      ) : (
        <div className="space-y-2">
          {documents.map((doc) => (
            <Card key={doc.id} className="group">
              <CardContent className="p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{doc.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(doc.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                {isPdfDoc(doc) && (
                  <Button size="sm" variant="outline" className="text-xs h-8" disabled={loadingDocId === doc.id || processingPriceList}
                    onClick={() => startDocAsPriceList(doc)} data-testid="use-as-price-list">
                    {loadingDocId === doc.id ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : null}
                    Use as price list
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => setDeleteId(doc.id)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      </div>

      {extractedData && (
        <PDFExtractReviewModal
          open={!!extractedData}
          onOpenChange={(o) => !o && setExtractedData(null)}
          extractedData={extractedData}
          supplierId={supplierId}
        />
      )}

      {supplierInfoExtracted && (
        <SupplierInfoReviewModal
          open={!!supplierInfoExtracted}
          onOpenChange={(o) => !o && setSupplierInfoExtracted(null)}
          supplierId={supplierId}
          supplierName={supplierName || "Supplier"}
          extracted={supplierInfoExtracted}
          onComplete={() => {
            queryClient.invalidateQueries({ queryKey: ["supplier-contacts", supplierId] });
            queryClient.invalidateQueries({ queryKey: ["supplier-detail", supplierId] });
          }}
        />
      )}

      <AlertDialog open={!!askPriceListDoc} onOpenChange={(o) => !o && setAskPriceListDoc(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Is this a price list?</AlertDialogTitle>
            <AlertDialogDescription>
              "{askPriceListDoc?.file_name}" looks like a price list. Pick its brand and category to add it under Price lists.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No, keep as document</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const d = askPriceListDoc; setAskPriceListDoc(null); if (d) startDocAsPriceList(d); }}>
              Yes, use as price list
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete document?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete "{deleteDoc?.file_name}".
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteDoc && deleteMutation.mutate(deleteDoc)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete catalog confirmation */}
      <AlertDialog open={showDeleteCatalog} onOpenChange={setShowDeleteCatalog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete PDF Catalog?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete all {catalogPageCount} PDF catalog pages? The supplier will be removed from the Visual Catalog until a new PDF is uploaded.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCatalog}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={deleteCatalogPages}
              disabled={deletingCatalog}
            >
              {deletingCatalog ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Deleting...</> : "Delete All Pages"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Upload price list: brand + category (brand-scoped replace) */}
      <AlertDialog open={showReplaceConfirm} onOpenChange={(o) => { if (!o) { setShowReplaceConfirm(false); setPendingReplaceFile(null); if (priceListInputRef.current) priceListInputRef.current.value = ""; } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{priceRows.some((r) => r.book && r.brand.toLowerCase() === uploadBrand.trim().toLowerCase()) ? `Replace ${uploadBrand} price list` : "Add price list"}</AlertDialogTitle>
            <AlertDialogDescription>
              {uploadBrand.trim() ? `Replaces only the old ${uploadBrand.trim()} list. Other brands are not touched.` : "Pick the brand, category and PDF."} Product prices only change after you import and confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Brand</p>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...priceRows.map((r) => r.brand), ...KNOWN_BRANDS.filter((k) => ["Samsung", "Comfee", "Alliance", "Midea"].includes(k)), ...(uploadBrand && !showNewBrand ? [uploadBrand] : [])])).map((b) => (
                  <button key={b} type="button" onClick={() => { setUploadBrand(b); setShowNewBrand(false); }}
                    className={`rounded-full border px-3 py-1 text-xs ${uploadBrand.toLowerCase() === b.toLowerCase() && !showNewBrand ? "border-primary text-primary font-semibold" : "border-input"}`}>{b}</button>
                ))}
                <button type="button" onClick={() => { setShowNewBrand(true); setUploadBrand(""); }}
                  className={`rounded-full border px-3 py-1 text-xs ${showNewBrand ? "border-primary text-primary font-semibold" : "border-input"}`}>+ New brand</button>
              </div>
              {showNewBrand && (
                <input autoFocus value={uploadBrand} onChange={(e) => setUploadBrand(e.target.value)} placeholder="New brand name"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" />
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Category</p>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((c) => (
                  <button key={c.value} type="button" onClick={() => setUploadCategory(c.value)}
                    className={`rounded-full border px-3 py-1 text-xs ${uploadCategory === c.value ? "border-primary text-primary font-semibold" : "border-input"}`}>{c.label}</button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">File</p>
              <button type="button" onClick={() => priceListInputRef.current?.click()}
                className="flex h-9 w-full items-center rounded-md border border-input bg-background px-3 text-sm text-left truncate">
                {pendingReplaceFile?.name || <span className="text-muted-foreground">Choose PDF…</span>}
              </button>
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={!uploadBrand.trim() || !pendingReplaceFile}
              onClick={() => { setShowReplaceConfirm(false); if (pendingReplaceFile) { processUpload(pendingReplaceFile, normalizeBrand(uploadBrand.trim()) || uploadBrand.trim(), uploadCategory); setPendingReplaceFile(null); } }}
            >
              Upload
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete all products confirmation */}
      <AlertDialog open={showDeleteProducts} onOpenChange={setShowDeleteProducts}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {productDeleteMode === "delete" ? "Permanently delete all products?" : "Archive all products?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {productDeleteMode === "delete"
                ? `This will permanently delete all ${activeProductCount} products for this supplier.`
                : `This will archive all ${activeProductCount} products for this supplier.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingProducts}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteAllProducts(productDeleteMode)}
              disabled={deletingProducts}
            >
              {deletingProducts
                ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" />{productDeleteMode === "delete" ? "Deleting..." : "Archiving..."}</>
                : productDeleteMode === "delete"
                  ? `Delete ${activeProductCount} Products`
                  : `Archive ${activeProductCount} Products`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* AI Import Preview Modal */}
      {importPreview && (
        <ImportPreviewModal
          open={!!importPreview}
          onOpenChange={(o) => !o && setImportPreview(null)}
          preview={importPreview}
          fileName={importFileName}
          onConfirm={handleImportConfirm}
          confirming={importConfirming}
          supplierId={supplierId}
          pageImages={importPageImages}
        />
      )}
    </div>
  );
};

export default SupplierDocumentsTab;
