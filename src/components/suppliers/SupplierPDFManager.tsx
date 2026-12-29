import MasterCatalogGate from "@/components/catalog/MasterCatalogGate";
import { useState, useMemo, useEffect, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { archiveProductIds, archiveMessage, deactivatePdfUploads } from "@/services/catalogArchive";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  FileText, Trash2, Eye, Search, Loader2, AlertTriangle, Database, HardDrive, Package, CheckCircle2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

interface PDFUploadRow {
  id: string;
  file_name: string | null;
  file_path: string | null;
  storage_path: string | null;
  file_url: string | null;
  created_at: string;
  status: string | null;
  supplier_id: string;
  suppliers: { id: string; name: string } | null;
  /** Current active book for this supplier+brand. Synthetic page-group rows are always active. */
  is_active?: boolean | null;
  brand?: string | null;
  /** Price-list category: aircon | heat_pump | solar | other. */
  category?: string | null;
  /** False for synthetic rows built from supplier_pdf_pages (no pdf_uploads row to flag). */
  can_activate?: boolean;
}

const CATEGORY_LABELS: Record<string, string> = { aircon: "Aircon", heat_pump: "Heat pump", solar: "Solar", other: "Other" };

/** Row returned by the activate_pdf_book_gate RPC (pre-activation math check). */
interface GateRow {
  product_code: string | null;
  brand: string | null;
  page_number: number | null;
  list_ex: number | null;
  cost_ex: number | null;
  discount_used: number | null;
  markup_used: number | null;
  expected_cost: number | null;
  expected_sell: number | null;
  selling_price: number | null;
  gate_flag: string;
  cost_delta: number | null;
  sell_minus_list: number | null;
}

interface SupplierPDFManagerProps {
  preFilterSupplierId?: string;
}

const STORAGE_BUCKETS = ["supplier-pdf-pages", "stock-documents", "product-image", "pdfs", "price-lists"];
const PREVIEW_BUCKETS = ["supplier-pdf-pages", "supplier-pdfs", "stock-documents", "price-lists", "pdfs"] as const;

type PreviewCandidate = {
  bucket?: string;
  path?: string;
  directUrl?: string;
  label: string;
};

const STORAGE_URL_PATTERN = /\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/;

const decodeStoragePath = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const extractStorageCandidateFromUrl = (value: string): PreviewCandidate | null => {
  try {
    const parsed = new URL(value);
    const match = `${parsed.pathname}${parsed.search}`.match(STORAGE_URL_PATTERN);
    if (!match) {
      return {
        directUrl: value,
        label: value,
      };
    }

    return {
      bucket: match[1],
      path: decodeStoragePath(match[2].split("?")[0]),
      directUrl: value,
      label: `${match[1]}/${decodeStoragePath(match[2].split("?")[0])}`,
    };
  } catch {
    return {
      directUrl: value,
      label: value,
    };
  }
};

const buildPreviewCandidates = (pdf: PDFUploadRow): PreviewCandidate[] => {
  const rawValues = [pdf.file_path, pdf.storage_path, pdf.file_url].filter(Boolean) as string[];
  const candidates: PreviewCandidate[] = [];

  for (const value of rawValues) {
    if (/^https?:\/\//i.test(value)) {
      const extracted = extractStorageCandidateFromUrl(value);
      if (extracted) candidates.push(extracted);
      continue;
    }

    const cleanValue = value.replace(/^\/+/, "");
    for (const bucket of PREVIEW_BUCKETS) {
      candidates.push({
        bucket,
        path: cleanValue,
        label: `${bucket}/${cleanValue}`,
      });
    }
  }

  if (pdf.supplier_id && pdf.file_name) {
    const supplierPath = `${pdf.supplier_id}/${pdf.file_name}`;
    for (const bucket of PREVIEW_BUCKETS) {
      candidates.push({
        bucket,
        path: supplierPath,
        label: `${bucket}/${supplierPath}`,
      });
    }
  }

  if (pdf.file_name) {
    for (const bucket of PREVIEW_BUCKETS) {
      candidates.push({
        bucket,
        path: pdf.file_name,
        label: `${bucket}/${pdf.file_name}`,
      });
    }
  }

  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.bucket || "url"}::${candidate.path || candidate.directUrl}`;
    if (!candidate.path && !candidate.directUrl) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const fetchPdfBlob = async (sourceUrl: string, fileName?: string) => {
  const response = await fetch(sourceUrl, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to fetch PDF (${response.status})`);
  }

  const rawBlob = await response.blob();
  if (!rawBlob.size) {
    throw new Error("Downloaded PDF is empty");
  }

  // Force correct MIME type — raw blob may have wrong/missing content-type
  const pdfBlob = new Blob([rawBlob], { type: "application/pdf" });
  return pdfBlob;
};

/**
 * "Delete" a price book = archive the products linked to it and deactivate the
 * book. Never deletes products, books, files or quote lines.
 */
async function deleteSinglePDF(pdf: PDFUploadRow) {
  if (pdf.id.startsWith("spp-")) return { success: true, productsDeleted: 0 };
  const { data: products } = await (supabase.from("supplier_products") as any)
    .select("id")
    .eq("pdf_upload_id", pdf.id)
    .or("archived.is.null,archived.eq.false");
  const ids = (products || []).map((p: any) => p.id);
  await archiveProductIds(ids);
  await deactivatePdfUploads({ id: pdf.id });
  return { success: true, productsDeleted: ids.length };
}
const PdfPreviewEmbed = ({ url, fileName }: { url: string; fileName?: string | null }) => {
  return (
    <iframe
      src={url}
      className="w-full h-full border border-border rounded-lg shadow-inner"
      style={{ minHeight: "500px" }}
      title={fileName || "PDF Preview"}
    />
  );
};

const SupplierPDFManager = ({ preFilterSupplierId }: SupplierPDFManagerProps) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [supplierFilter, setSupplierFilter] = useState(preFilterSupplierId || "all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<PDFUploadRow | null>(null);
  const [deleteProductCount, setDeleteProductCount] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDebugMessage, setPreviewDebugMessage] = useState<string | null>(null);
  const [purgingOrphans, setPurgingOrphans] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState<{ title: string; message: string; label: string; run: () => Promise<void> } | null>(null);
  const [activateLinkedCount, setActivateLinkedCount] = useState<number | null>(null);
  const [activateTarget, setActivateTarget] = useState<PDFUploadRow | null>(null);
  const [activateWarning, setActivateWarning] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [gateRows, setGateRows] = useState<GateRow[] | null>(null);
  const [gateRunning, setGateRunning] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const clearPreviewUrl = useCallback((url?: string | null) => {
    if (url?.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }, []);

  const resetPreviewState = useCallback(() => {
    setPreviewOpen(false);
    setPreviewLoading(false);
    setPreviewError(null);
    setPreviewDebugMessage(null);
    setPreviewFileName(null);
    setPreviewUrl((current) => {
      clearPreviewUrl(current);
      return null;
    });
  }, [clearPreviewUrl]);

  useEffect(() => {
    return () => {
      clearPreviewUrl(previewUrl);
    };
  }, [previewUrl, clearPreviewUrl]);

  /**
   * Catalog SoT: exactly one active brochure per supplier+brand. Activating a
   * book deactivates its siblings, so SKUs dropped from the new book fall off
   * the quote picker. Warn first when those SKUs sit on open draft quotes.
   */
  const runGate = useCallback(async (pdfId: string) => {
    setGateRunning(true);
    setGateError(null);
    setGateRows(null);
    try {
      const { data, error } = await (supabase as any).rpc("activate_pdf_book_gate", {
        p_pdf_upload_id: pdfId,
        p_sample_n: 10,
      });
      if (error) throw error;
      setGateRows((data || []) as GateRow[]);
    } catch (e: any) {
      setGateError(e?.message || "Could not run the price check");
    } finally {
      setGateRunning(false);
    }
  }, []);

  const gateFailures = (gateRows || []).filter((r) => r.gate_flag !== "PASS");
  const activateOk = !!gateRows && gateRows.length > 0 && gateFailures.length === 0;

  const handleActivateClick = async (pdf: PDFUploadRow) => {
    setActivateWarning(null);
    setActivateLinkedCount(null);
    setActivateTarget(pdf);
    void (supabase.from("supplier_products") as any)
      .select("id", { count: "exact", head: true })
      .eq("pdf_upload_id", pdf.id)
      .then(({ count }: any) => setActivateLinkedCount(count ?? 0));
    void runGate(pdf.id);
    try {
      let siblings = (supabase.from("pdf_uploads") as any)
        .select("id")
        .eq("supplier_id", pdf.supplier_id)
        .neq("id", pdf.id);
      siblings = pdf.brand ? siblings.eq("brand", pdf.brand) : siblings.is("brand", null);
      const { data: sibRows } = await siblings;
      const sibIds = (sibRows || []).map((r: any) => r.id);
      if (!sibIds.length) return;

      const { data: prods } = await (supabase.from("supplier_products") as any)
        .select("id")
        .in("pdf_upload_id", sibIds)
        .or("archived.is.null,archived.eq.false");
      const prodIds = (prods || []).map((r: any) => r.id);
      if (!prodIds.length) return;

      const { data: lines } = await (supabase.from("quote_items") as any)
        .select("quote_id, quotes!inner(status)")
        .in("product_id", prodIds)
        .eq("quotes.status", "draft");
      const affected = new Set((lines || []).map((l: any) => l.quote_id));
      if (affected.size > 0) {
        setActivateWarning(
          `${affected.size} open draft quote${affected.size === 1 ? "" : "s"} still use products from the previous book. Those lines keep their saved prices, but the products will no longer be searchable.`,
        );
      }
    } catch {
      /* warning is best-effort — never block activation on it */
    }
  };

  const handleActivateConfirm = async () => {
    if (!activateTarget) return;
    if (!activateOk) {
      toast({
        title: "Price check failed — not activated",
        description: gateRows && gateRows.length === 0
          ? "No products found on this book to check."
          : `${gateFailures.length} sampled product${gateFailures.length === 1 ? "" : "s"} did not match the expected cost/sell maths.`,
        variant: "destructive",
      });
      return;
    }
    if (activateTarget.id.startsWith("spp-") || activateTarget.can_activate === false) {
      toast({
        title: "This is a legacy page set",
        description: "It has no price book behind it, so it can only be viewed. Re-upload the PDF to make it live.",
        variant: "destructive",
      });
      return;
    }
    setActivating(true);
    try {
      let deactivate = (supabase.from("pdf_uploads") as any)
        .update({ is_active: false })
        .eq("supplier_id", activateTarget.supplier_id)
        .neq("id", activateTarget.id);
      deactivate = activateTarget.brand
        ? deactivate.eq("brand", activateTarget.brand)
        : deactivate.is("brand", null);
      await deactivate;

      const { error } = await (supabase.from("pdf_uploads") as any)
        .update({ is_active: true, activated_at: new Date().toISOString() })
        .eq("id", activateTarget.id);
      if (error) throw error;

      // ── Swap the live catalogue over to this book (soft only, never deletes):
      //    same supplier + same brand products that came from another book get
      //    archived, and the products on this book go live.
      let archiveOthers = (supabase.from("supplier_products") as any)
        .update({ archived: true, archived_at: new Date().toISOString() })
        .eq("supplier_id", activateTarget.supplier_id)
        .neq("pdf_upload_id", activateTarget.id)
        .eq("archived", false);
      archiveOthers = activateTarget.brand
        ? archiveOthers.eq("brand", activateTarget.brand)
        : archiveOthers.is("brand", null);
      await archiveOthers;

      await (supabase.from("supplier_products") as any)
        .update({ archived: false, archived_at: null, is_active: true })
        .eq("pdf_upload_id", activateTarget.id);

      toast({ title: "Active price book updated", description: activateTarget.file_name || "" });
      queryClient.invalidateQueries({ queryKey: ["pdf-uploads-manager"] });
      queryClient.invalidateQueries({ queryKey: ["quote-builder-products"] });
      setActivateTarget(null);
      setActivateWarning(null);
      setGateRows(null);

    } catch (e: any) {
      toast({ title: "Could not activate", description: e?.message || "Unknown error", variant: "destructive" });
    } finally {
      setActivating(false);
    }
  };

  // Fetch all PDFs — merge pdf_uploads AND supplier_pdf_pages (grouped by filename)
  const { data: pdfUploads = [], isLoading } = useQuery({
    queryKey: ["pdf-uploads-manager"],
    queryFn: async () => {
      // Source 1: pdf_uploads table (legacy)
      const { data: uploadsData } = await (supabase.from("pdf_uploads") as any)
        .select(`id, file_name, file_path, storage_path, file_url, created_at, status, supplier_id, is_active, brand, category, suppliers ( id, name )`)
        .order("created_at", { ascending: false });
      const uploads = ((uploadsData || []) as PDFUploadRow[]).map((u) => ({
        ...u,
        is_active: u.is_active !== false,
        can_activate: true,
      }));

      // Source 2: supplier_pdf_pages table (used by import pipeline)
      const { data: pagesData } = await (supabase.from("supplier_pdf_pages") as any)
        .select("id, supplier_id, pdf_filename, page_number, page_image_url, uploaded_at, pdf_storage_path");
      const pages = pagesData || [];

      // Group pages by supplier_id + pdf_filename
      const pageGroups: Record<string, any[]> = {};
      for (const p of pages) {
        const key = `${p.supplier_id}::${p.pdf_filename}`;
        if (!pageGroups[key]) pageGroups[key] = [];
        pageGroups[key].push(p);
      }

      // Build a set of filenames already covered by pdf_uploads
      const coveredFiles = new Set(uploads.map(u => u.file_name).filter(Boolean));

      // Get all suppliers to resolve names → UUIDs
      const { data: allSuppliers } = await supabase.from("suppliers").select("id, name");
      const supplierByName: Record<string, { id: string; name: string }> = {};
      const supplierById: Record<string, { id: string; name: string }> = {};
      for (const s of allSuppliers || []) {
        supplierByName[s.name.toLowerCase().trim()] = s;
        supplierById[s.id] = s;
      }

      // Create synthetic PDFUploadRow entries from supplier_pdf_pages groups
      for (const [key, groupPages] of Object.entries(pageGroups)) {
        const filename = groupPages[0].pdf_filename;
        if (coveredFiles.has(filename)) continue; // already in pdf_uploads

        const supplierIdText = groupPages[0].supplier_id?.trim() || "";
        // Resolve supplier: try by UUID first, then by name
        const resolvedSupplier = supplierById[supplierIdText]
          || supplierByName[supplierIdText.toLowerCase()]
          || null;

        const syntheticId = `spp-${key.replace(/[^a-zA-Z0-9]/g, "_")}`;
        const pdfStoragePath = groupPages.find((p: any) => p.pdf_storage_path)?.pdf_storage_path || null;

        uploads.push({
          id: syntheticId,
          file_name: filename,
          file_path: pdfStoragePath,
          storage_path: pdfStoragePath,
          file_url: pdfStoragePath,
          created_at: groupPages[0].uploaded_at || new Date().toISOString(),
          status: "parsed",
          supplier_id: resolvedSupplier?.id || supplierIdText,
          suppliers: resolvedSupplier ? { id: resolvedSupplier.id, name: resolvedSupplier.name } : null,
          is_active: true,
          brand: null,
          can_activate: false,
        });
      }

      // Sort by date descending
      uploads.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      return uploads;
    },
  });

  // Fetch product counts per PDF (by pdf_upload_id + by supplier_id for synthetic entries)
  const { data: productCounts = {} } = useQuery({
    queryKey: ["pdf-product-counts", pdfUploads.map((p) => p.id).join(",")],
    enabled: pdfUploads.length > 0,
    queryFn: async () => {
      const counts: Record<string, number> = {};

      // Real pdf_upload_id counts
      const realIds = pdfUploads.filter(p => !p.id.startsWith("spp-")).map(p => p.id);
      if (realIds.length > 0) {
        const { data } = await (supabase.from("supplier_products") as any)
          .select("id, pdf_upload_id")
          .in("pdf_upload_id", realIds);
        for (const row of data || []) {
          counts[row.pdf_upload_id] = (counts[row.pdf_upload_id] || 0) + 1;
        }
      }

      // Fallback: for real entries with 0 products by pdf_upload_id, count by supplier_id
      const realEntries = pdfUploads.filter(p => !p.id.startsWith("spp-"));
      for (const entry of realEntries) {
        if (!counts[entry.id] && entry.supplier_id) {
          const { count } = await (supabase.from("supplier_products") as any)
            .select("id", { count: "exact", head: true })
            .eq("supplier_id", entry.supplier_id);
          counts[entry.id] = count || 0;
        }
      }

      // For synthetic entries, count products by supplier_id
      const syntheticEntries = pdfUploads.filter(p => p.id.startsWith("spp-"));
      for (const entry of syntheticEntries) {
        const { count } = await (supabase.from("supplier_products") as any)
          .select("id", { count: "exact", head: true })
          .eq("supplier_id", entry.supplier_id);
        counts[entry.id] = count || 0;
      }

      return counts;
    },
  });

  // Fetch suppliers for filter dropdown
  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers-list-filter"],
    queryFn: async () => {
      const { data } = await supabase.from("suppliers").select("id, name").order("name");
      return data || [];
    },
  });

  // Filter
  const filtered = useMemo(() => {
    return pdfUploads.filter((pdf) => {
      if (supplierFilter !== "all" && pdf.supplier_id !== supplierFilter) return false;
      if (statusFilter !== "all" && (pdf.status || "pending") !== statusFilter) return false;
      if (brandFilter !== "all" && (pdf.brand || "__none") !== brandFilter) return false;
      if (searchTerm && !(pdf.file_name || "").toLowerCase().includes(searchTerm.toLowerCase())) return false;
      return true;
    });
  }, [pdfUploads, supplierFilter, statusFilter, brandFilter, searchTerm]);

  const brandOptions = useMemo(
    () => Array.from(new Set(pdfUploads.map((p) => p.brand).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b)),
    [pdfUploads],
  );

  // Stats
  const totalProducts = Object.values(productCounts).reduce((a, b) => a + b, 0);

  const handleDeleteClick = async (pdf: PDFUploadRow) => {
    const { count } = await (supabase.from("supplier_products") as any)
      .select("id", { count: "exact", head: true })
      .eq("pdf_upload_id", pdf.id);
    setDeleteProductCount(count ?? productCounts[pdf.id] ?? 0);
    setDeleteTarget(pdf);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await deleteSinglePDF(deleteTarget);
      toast({
        title: `${deleteTarget.file_name || "PDF"} deactivated`,
        description: `${result.productsDeleted} products archived. Existing quotes are not changed.`,
      });
      queryClient.invalidateQueries({ queryKey: ["pdf-uploads-manager"] });
      queryClient.invalidateQueries({ queryKey: ["pdf-product-counts"] });
    } catch (err: any) {
      toast({ title: "Archive failed", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleBulkDelete = async () => {
    const targets = filtered.filter((p) => selectedIds.has(p.id));
    setBulkDeleting(true);
    setBulkProgress({ current: 0, total: targets.length });
    let totalProducts = 0;
    for (let i = 0; i < targets.length; i++) {
      setBulkProgress({ current: i + 1, total: targets.length });
      const result = await deleteSinglePDF(targets[i]);
      totalProducts += result.productsDeleted;
    }
    toast({
      title: `${targets.length} price lists deactivated`,
      description: `${totalProducts} products archived. Existing quotes are not changed.`,
    });
    setSelectedIds(new Set());
    setBulkDeleting(false);
    queryClient.invalidateQueries({ queryKey: ["pdf-uploads-manager"] });
    queryClient.invalidateQueries({ queryKey: ["pdf-product-counts"] });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((p) => p.id)));
    }
  };

  const handlePreview = async (pdf: PDFUploadRow) => {
    const previewName = pdf.file_name || "Selected PDF";

    try {
      setPreviewOpen(true);
      setPreviewLoading(true);
      setPreviewError(null);
      setPreviewFileName(previewName);
      setPreviewDebugMessage(`[Preview Debug] Opening preview for ${previewName}`);
      setPreviewUrl((current) => {
        clearPreviewUrl(current);
        return null;
      });

      toast({
        title: "[Preview Debug] Opening preview...",
        description: previewName,
      });

      const candidates = buildPreviewCandidates(pdf);
      if (candidates.length === 0) {
        throw new Error("No file path found for this PDF");
      }

      let lastError: Error | null = null;

      for (const candidate of candidates) {
        try {
          setPreviewDebugMessage(`[Preview Debug] Trying ${candidate.label}`);

          let blob: Blob;

          if (candidate.bucket && candidate.path) {
            const { data, error } = await supabase.storage.from(candidate.bucket).createSignedUrl(candidate.path, 60);
            if (error) throw new Error(error.message);
            if (!data?.signedUrl) throw new Error("Signed URL was not created");

            blob = await fetchPdfBlob(data.signedUrl, previewName);
          } else if (candidate.directUrl) {
            blob = await fetchPdfBlob(candidate.directUrl, previewName);
          } else {
            throw new Error("Preview candidate is missing a usable source");
          }

          const nextBlobUrl = URL.createObjectURL(blob);

          setPreviewUrl((current) => {
            clearPreviewUrl(current);
            return nextBlobUrl;
          });

          const sizeKb = Math.max(1, Math.round(blob.size / 1024));
          setPreviewDebugMessage(`[Preview Debug] Preview ready from ${candidate.label} (${sizeKb} KB)`);
          toast({
            title: "[Preview Debug] Blob loaded successfully",
            description: `${sizeKb} KB PDF ready`,
          });
          return;
        } catch (candidateError: any) {
          lastError = candidateError instanceof Error ? candidateError : new Error(candidateError?.message || "Unknown preview error");
          setPreviewDebugMessage(`[Preview Debug] ${candidate.label} failed: ${lastError.message}`);
        }
      }

      throw lastError || new Error("Could not load PDF from any storage path");
    } catch (err: any) {
      const message = err.message || "Could not load PDF preview";
      setPreviewError(message);
      setPreviewDebugMessage(`[Preview Debug] Preview failed: ${message}`);
      toast({
        title: "Preview failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <FileText className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{pdfUploads.length}</p>
              <p className="text-xs text-muted-foreground">Total PDFs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Package className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{totalProducts}</p>
              <p className="text-xs text-muted-foreground">Products from PDFs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <HardDrive className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{pdfUploads.length}</p>
              <p className="text-xs text-muted-foreground">Files in Storage</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Purge Orphaned Products */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            const pdfIds = new Set(pdfUploads.map(p => p.id));
            const { data: orphans } = await (supabase.from("supplier_products") as any)
              .select("id, pdf_upload_id")
              .not("pdf_upload_id", "is", null)
              .or("archived.is.null,archived.eq.false");
            const orphanIds = (orphans || []).filter((p: any) => !pdfIds.has(p.pdf_upload_id)).map((p: any) => p.id);
            if (orphanIds.length === 0) {
              toast({ title: "No orphaned products found", description: "All products are linked to existing PDFs." });
              return;
            }
            setConfirmArchive({
              title: "Archive orphaned products?",
              message: archiveMessage(orphanIds.length, 0),
              label: `Archive ${orphanIds.length} products`,
              run: async () => {
                setPurgingOrphans(true);
                try {
                  await archiveProductIds(orphanIds);
                  toast({ title: `Archived ${orphanIds.length} orphaned products`, description: "Existing quotes are not changed." });
                  queryClient.invalidateQueries({ queryKey: ["pdf-product-counts"] });
                  queryClient.invalidateQueries({ queryKey: ["quote-builder-products"] });
                } catch (err: any) {
                  toast({ title: "Archive failed", description: err.message, variant: "destructive" });
                } finally {
                  setPurgingOrphans(false);
                }
              },
            });
          }}
          disabled={purgingOrphans}
        >
          {purgingOrphans ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Trash2 className="h-4 w-4 mr-1" />}
          Archive Orphaned Products
        </Button>
        <span className="text-xs text-muted-foreground">Archive products whose source PDF no longer exists</span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search file name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={supplierFilter} onValueChange={setSupplierFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="All Suppliers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Suppliers</SelectItem>
            {suppliers.map((s: any) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="parsed">Parsed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={brandFilter} onValueChange={setBrandFilter}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="All Brands" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Brands</SelectItem>
            {brandOptions.map((b) => (
              <SelectItem key={b} value={b}>{b}</SelectItem>
            ))}
            <SelectItem value="__none">No brand</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
          <span className="text-sm font-medium">{selectedIds.size} selected</span>
          <Button
            variant="destructive"
            size="sm"
            onClick={async () => {
              const targets = filtered.filter((p) => selectedIds.has(p.id) && !p.id.startsWith("spp-"));
              const ids = targets.map((t) => t.id);
              const { count } = ids.length ? await (supabase.from("supplier_products") as any).select("id", { count: "exact", head: true }).in("pdf_upload_id", ids).or("archived.is.null,archived.eq.false") : { count: 0 };
              setConfirmArchive({ title: "Archive selected price lists?", message: archiveMessage(count ?? 0, targets.length), label: `Archive ${count ?? 0} products`, run: handleBulkDelete });
            }}
            disabled={bulkDeleting}
          >
            {bulkDeleting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Trash2 className="h-4 w-4 mr-1" />}
            Archive Selected
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
            Deselect All
          </Button>
          {bulkDeleting && (
            <div className="flex-1 max-w-xs">
              <Progress value={(bulkProgress.current / bulkProgress.total) * 100} className="h-2" />
              <p className="text-xs text-muted-foreground mt-1">
                Deleting {bulkProgress.current} of {bulkProgress.total}...
              </p>
            </div>
          )}
        </div>
      )}

      {/* Table */}
      {isLoading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Database className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p>No PDF uploads found</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={selectedIds.size === filtered.length && filtered.length > 0}
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>File Name</TableHead>
                <TableHead>Uploaded</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Products</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((pdf) => (
                <TableRow key={pdf.id}>
                  <TableCell>
                    <Checkbox
                      checked={selectedIds.has(pdf.id)}
                      onCheckedChange={() => toggleSelect(pdf.id)}
                    />
                  </TableCell>
                  <TableCell className="font-medium">{pdf.suppliers?.name || "Unknown"}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="truncate max-w-[200px]">{pdf.file_name || "Untitled"}</span>
                      {pdf.brand && (
                        <Badge variant="outline" className="text-caption shrink-0 border-primary/40 text-primary">{pdf.brand}</Badge>
                      )}
                      {pdf.category && pdf.category !== "aircon" && (
                        <Badge variant="secondary" className="text-caption shrink-0">{CATEGORY_LABELS[pdf.category] || pdf.category}</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {format(new Date(pdf.created_at), "dd MMM yyyy")}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        (pdf.status || "pending") === "parsed" ? "default" :
                        (pdf.status || "pending") === "failed" ? "destructive" : "secondary"
                      }
                      className="text-xs"
                    >
                      {pdf.status || "pending"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {productCounts[pdf.id] || 0}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handlePreview(pdf)}
                        title="Preview"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {pdf.can_activate !== false && (
                        pdf.is_active ? (
                          <Badge variant="default" className="text-xs self-center">Active</Badge>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleActivateClick(pdf)}
                            title="Make this the active price book"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </Button>
                        )
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteClick(pdf)}
                        title="Archive"
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Activate Confirmation */}
      <AlertDialog open={!!activateTarget} onOpenChange={(o) => { if (!o) { setActivateTarget(null); setActivateWarning(null); setGateRows(null); setGateError(null); } }}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Make this the active price book?</AlertDialogTitle>
            <AlertDialogDescription>
              {activateTarget?.file_name || "This PDF"} becomes the current book for{" "}
              {activateTarget?.suppliers?.name || "this supplier"}
              {activateTarget?.brand ? ` — ${activateTarget.brand}` : ""}. Earlier books for the same brand are marked superseded.
              {activateWarning ? ` ${activateWarning}` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-md border p-3 text-sm">
            {gateRunning && <p className="text-muted-foreground">Checking sample prices…</p>}
            {!gateRunning && gateError && (
              <p className="text-destructive">Price check could not run: {gateError}</p>
            )}
            {!gateRunning && !gateError && gateRows && gateRows.length === 0 && (
              <p className="text-destructive">
                No products are linked to this book, so its prices can't be checked and it can't go live.
                Re-import the price list PDF for this supplier — the import links each product to the book it came from.
              </p>
            )}
            {!gateRunning && !gateError && gateRows && gateRows.length > 0 && activateOk && (
              <p className="text-green-600 dark:text-green-500">
                Price check passed on {gateRows.length} sampled product{gateRows.length === 1 ? "" : "s"}.
              </p>
            )}
            {!gateRunning && !gateError && gateFailures.length > 0 && (
              <div className="space-y-2">
                <p className="text-destructive font-medium">
                  {gateFailures.length} of {gateRows?.length} sampled products failed — activation blocked.
                </p>
                <div className="max-h-56 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground">
                      <tr className="text-left">
                        <th className="py-1 pr-2">Code</th>
                        <th className="py-1 pr-2">Pg</th>
                        <th className="py-1 pr-2">Issue</th>
                        <th className="py-1 pr-2 text-right">List</th>
                        <th className="py-1 pr-2 text-right">Cost</th>
                        <th className="py-1 pr-2 text-right">Exp cost</th>
                        <th className="py-1 pr-2 text-right">Exp sell</th>
                        <th className="py-1 pr-2 text-right">Δ cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gateFailures.map((r, i) => (
                        <tr key={`${r.product_code}-${i}`} className="border-t">
                          <td className="py-1 pr-2 font-mono">{r.product_code || "—"}</td>
                          <td className="py-1 pr-2">{r.page_number ?? "—"}</td>
                          <td className="py-1 pr-2">{r.gate_flag}</td>
                          <td className="py-1 pr-2 text-right">{r.list_ex ?? "—"}</td>
                          <td className="py-1 pr-2 text-right">{r.cost_ex ?? "—"}</td>
                          <td className="py-1 pr-2 text-right">{r.expected_cost ?? "—"}</td>
                          <td className="py-1 pr-2 text-right">{r.expected_sell ?? "—"}</td>
                          <td className="py-1 pr-2 text-right">{r.cost_delta ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={activating}>Cancel</AlertDialogCancel>
            {!gateRunning && (gateError || gateFailures.length > 0) && (
              <Button
                variant="outline"
                onClick={() => activateTarget && runGate(activateTarget.id)}
                disabled={activating}
              >
                Re-run check
              </Button>
            )}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <AlertDialogAction
                      onClick={(e) => { e.preventDefault(); handleActivateConfirm(); }}
                      disabled={activating || gateRunning || !activateOk || activateLinkedCount === 0}
                    >
                      {activating ? "Activating…" : "Activate"}
                    </AlertDialogAction>
                  </span>
                </TooltipTrigger>
                {activateLinkedCount === 0 && (
                  <TooltipContent>No products are linked to this price list, so it can't be activated.</TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Archive price list
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <div className="rounded-lg bg-muted p-3 space-y-1">
                  <p><span className="font-semibold inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />File:</span> {deleteTarget?.file_name}</p>
                  <p><span className="font-medium">Supplier:</span> {deleteTarget?.suppliers?.name}</p>
                  <p><span className="font-medium">Uploaded:</span> {deleteTarget ? format(new Date(deleteTarget.created_at), "dd MMM yyyy HH:mm") : ""}</p>
                </div>
                <p className="text-destructive font-medium">
                  {archiveMessage(deleteProductCount, deleteTarget?.id.startsWith("spp-") ? 0 : 1, deleteTarget?.suppliers?.name || undefined)}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Trash2 className="h-4 w-4 mr-1" />}
              Archive {deleteProductCount} products
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Generic archive confirmation */}
      <AlertDialog open={!!confirmArchive} onOpenChange={(o) => !o && setConfirmArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              {confirmArchive?.title}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-destructive font-medium">{confirmArchive?.message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { const c = confirmArchive; setConfirmArchive(null); void c?.run(); }}
            >
              {confirmArchive?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* PDF Preview */}
      <Dialog open={previewOpen} onOpenChange={(open) => {
        if (!open) {
          resetPreviewState();
        }
      }}>
        <DialogContent className="max-w-[95vw] w-[1150px] h-[92vh] max-h-[95vh] flex flex-col p-0">
          <div className="flex shrink-0 items-center justify-between border-b px-4 py-2">
            <DialogTitle className="text-sm font-semibold">PDF Preview</DialogTitle>
            <div className="flex items-center gap-1.5">
              {previewUrl && (
                <>
                  <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                    <a href={previewUrl} target="_blank" rel="noopener noreferrer">Open in new tab</a>
                  </Button>
                  <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                    <a href={previewUrl} download={previewFileName || "supplier-document.pdf"}>Download</a>
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {previewDebugMessage && (
              <div className="shrink-0 border-b bg-muted/40 px-4 py-1.5 text-caption text-muted-foreground">
                {previewDebugMessage}
              </div>
            )}

            {previewLoading ? (
              <div className="flex flex-1 items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span className="text-sm">Loading preview...</span>
              </div>
            ) : previewError ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center text-muted-foreground">
                <AlertTriangle className="h-8 w-8 text-destructive" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">Preview failed</p>
                  <p className="text-sm text-muted-foreground">{previewError}</p>
                </div>
                {previewUrl && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <a href={previewUrl} target="_blank" rel="noopener noreferrer">Open in new tab</a>
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={previewUrl} download={previewFileName || "supplier-document.pdf"}>Download PDF</a>
                    </Button>
                  </div>
                )}
              </div>
            ) : previewUrl ? (
              <div className="flex-1 p-6 bg-muted/30 overflow-hidden">
                <PdfPreviewEmbed url={previewUrl} fileName={previewFileName} />
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                No preview selected.
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const GatedSupplierPDFManager = (props: SupplierPDFManagerProps) => (
  <MasterCatalogGate><SupplierPDFManager {...props} /></MasterCatalogGate>
);

export default GatedSupplierPDFManager;
