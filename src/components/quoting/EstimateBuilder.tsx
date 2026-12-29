import { stockLabel } from "@/lib/specials";
import type { PdfSelectedProduct } from "@/types/pdfSelection";
import "./fl-builder.css";
import { usePdfBasket } from "@/lib/pdfBasketStore";
import { matchChosenToLines } from "@/lib/chosenItems";
import ChosenItemsList from "./ChosenItemsList";
import FloatingSelectedItems from "@/components/catalog/quote-builder/FloatingSelectedItems";
/** Side pane beside the quote from large tablets up (Johan 30 Oct: 1024+, was 1280). */
export const SIDE_PANE_MIN = 1024;
const CHOSEN_PIN_OPEN_KEY = "fl-chosen-pin-open";
const CHOSEN_PIN_POS_KEY = "fl-chosen-pin-pos";
/**
 * EstimateBuilder — the single quote surface on /admin/estimates/:id.
 *
 * The estimate document IS the editor: areas are section headers, lines are
 * editable in place, and everything writes into the already-open quoteId via
 * QuoteContext (quote_items / quote_areas). Cost, markup and profit live in a
 * separate staff card outside the pdf capture root.
 */
import { useQuoteEditors } from "@/hooks/useQuoteEditors";
import RemoveUnitDialog from "@/components/quoting/RemoveUnitDialog";
import ClientNoteBox from "@/components/quoting/ClientNoteBox";
import QuoteDocumentsBox from "@/components/quoting/QuoteDocumentsBox";
import QuoteDrawingsBox from "@/components/quoting/QuoteDrawingsBox";
import { QuoteSitePhotosEditor } from "@/components/quoting/QuoteSitePhotos";
import { linkedToUnit } from "@/lib/unitInstallLinks";
import { useIsPhone } from "@/hooks/useIsPhone";
import { isLabourItem } from "@/lib/labour";
import { useQbView, setQbView, allowPinchZoom } from "@/lib/qbView";
import PaymentPlanPicker from "@/components/quoting/PaymentPlanPicker";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type MutableRefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuoteContext, trackQuoteWrite } from "@/contexts/QuoteContext";
import { quoteVatAndTotal } from "@/utils/quoteTransformers";
import { unassignedLabourLines, jobModeLabourLines } from "@/lib/areaLabour";
import { Button } from "@/components/ui/button";
import { Plus, ChevronDown, Loader2, Pin } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useQuoteBuilderProducts } from "@/hooks/useQuoteBuilderProducts";
import { installTag, qtyUnitLabel, BRACKET_OPTIONS } from "@/lib/installTemplates";
import { AC_PRODUCT_FIELDS } from "@/lib/acProductInfo";
import { qtyLabel, shortInstallName, kitTitleFromMetadata, kitContents, isAcUnitLine } from "@/lib/lineDisplay";
import { catalogLineFields, kitSwapPatch, isMetreLine, metreLineTotal, kitLengthPatch } from "@/lib/mandy/quoteOps";
import { useQuoteBuilderBundles } from "@/hooks/useQuoteBuilderBundles";
import { swappableKits, kitSizeLabel } from "@/lib/kitSizes";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { formatRand } from "@/utils/formatRand";
import { useActiveSpecials } from "@/hooks/useActiveSpecials";
import LabourModeSwitch, { useLabourModeSwitch } from "@/components/quoting/LabourModeSwitch";
import QuoteLockBanner from "./QuoteLockBanner";
import SurveyReportChip from "@/components/survey/SurveyReportChip";
import EstimateDocument, { type EstimateEditArea } from "@/components/quoting/EstimateDocument";
import PreviewClickSurface from "@/components/documents/PreviewClickSurface";
import LiveClientPreview from "@/components/quoting/LiveClientPreview";
import PriceListPane from "@/components/quoting/PriceListPane";
import PriceListSheet from "@/components/quoting/PriceListSheet";
import { canSeePriceListPdfs } from "@/lib/priceListPdf";
import { useRole } from "@/hooks/useRole";
import DocumentStyleSwitch from "@/components/quoting/DocumentStyleSwitch";
import { useQuoteUnitCards } from "@/components/quoting/QuoteUnitCards";
import { requestProductImages, reviewProductImage, uploadReplacementImage, usePendingProductImages } from "@/lib/findProductImage";
import { uploadQuoteLineImage } from "@/lib/quoteLinePhoto";
import { useLivePreviewPref, useIsWideScreen } from "@/hooks/useLivePreviewPref";
import { useAuth } from "@/contexts/AuthContext";
import QuoteQuickEditor from "@/components/quoting/QuoteQuickEditor";
import StaffMarginCard, { lineUnitCostOrNull } from "@/components/quoting/StaffMarginCard";
import SalespersonHistoryLine from "@/components/quoting/SalespersonHistoryLine";
import PricingChecksRow from "@/components/quoting/PricingChecksRow";
import { useMarginView } from "@/hooks/useMarginView";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useLabourNorms } from "@/hooks/useLabourNorms";
import { serviceNormKey } from "@/lib/pricingChecks";
import { servicePriceEdited, servicePricePatch } from "@/lib/catalogServices";
import { areaLabourStatus, countAcUnits, labourTargetAreaId, normalizeLabourMode, isJobLabour, defaultLabourHours } from "@/lib/areaLabour";
import { labourFields, planLabour, standardLabourRate } from "@/lib/labour";
import { quoteLineDrift } from "@/lib/priceGuard";

interface Props {
  /** Optional read-only Visual PDF basket, forwarded to the area add drop-downs. */
  pdfBasket?: PdfSelectedProduct[];
  quoteNumber: string;
  issueDate: string;
  validUntil?: string | null;
  customerName: string;
  customerCompany?: string | null;
  customerAddress?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerVat?: string | null;
  siteAddress?: string | null;
  vatRate: number;
  notes?: string | null;
  termsText?: string | null;
  onChanged?: () => void;
  /** Note for client is rendered elsewhere (estimate page settings panel). */
  hideClientNote?: boolean;
  /** Area-first PDF builder: one always-on item search per area + one combined Add menu; no separate presence. */
  areaFirst?: boolean;
  areaCreationControl?: ReactNode;
  /** Accepted / invoiced, or a company that cannot be written: the editor cannot be changed. */
  readOnly?: boolean;
  /** Tap the client preview (or the locked document) to open the page's choice. */
  onDocumentPress?: () => void;
  /** Page calls this to leave the client preview and show the estimate editor. */
  focusEditorRef?: MutableRefObject<() => void>;
}

/** Header shown for the default catch-all section (named areas keep their name). */
const DEFAULT_SECTION_LABEL = "Add items to quote";
/** Stable fallback: a fresh {} each render re-runs editAreas -> collapse layout effect -> setState loop. */
const EMPTY_PRODUCT_INFO: Record<string, any> = {};

const discountAmountFor = (subtotal: number, type: string | null, value: number) => {
  if (type === "percentage" || type === "percent") return (subtotal * value) / 100;
  if (type === "fixed") return value;
  return 0;
};


export default function EstimateBuilder({
  quoteNumber,
  issueDate,
  validUntil,
  customerName,
  customerCompany,
  customerAddress,
  customerEmail,
  customerPhone,
  customerVat,
  siteAddress,
  vatRate,
  notes,
  termsText,
  onChanged,
  hideClientNote,
  pdfBasket,
  areaFirst = false,
  areaCreationControl,
  readOnly = false,
  onDocumentPress,
  focusEditorRef,
}: Props) {
  const {
    quoteId, meta, areas, items, loading, error, serverReady,
    addArea, updateArea, deleteArea, updateItem, deleteItem, updateQuote, addItem, refetch,
  } = useQuoteContext();
  const [savedPdfBasket, saveChosenBasket] = usePdfBasket(quoteId);
  const labourMode = normalizeLabourMode((meta as any)?.labour_mode);
  const { others: otherEditors } = useQuoteEditors(areaFirst ? null : quoteId, "estimate");
  const builderEditor = otherEditors.find((e) => e.surface === "builder");
  const [removeUnit, setRemoveUnit] = useState<{ id: string; linked: string[] } | null>(null);
  const deleteUnitLine = (id: string, linked: string[], removeAll: boolean) => {
    const cur = items.find((i) => i.id === id);
    void deleteItem(id);
    for (const lid of linked) {
      if (removeAll) void deleteItem(lid);
      else {
        const l = items.find((i) => i.id === lid);
        if (l) { const { install: _drop, ...rest } = (l.metadata || {}) as any; void updateItem(lid, { metadata: rest } as any); }
      }
    }
    if (selectedLineId === id) setSelectedLineId(null);
    onChanged?.();
  };
  const { products: liveProducts } = useQuoteBuilderProducts();
  const { bundles } = useQuoteBuilderBundles();
  const { toast } = useToast();
  const margin = useMarginView(quoteId ?? null, meta?.company_id ?? null);
  const { find: findSpecial } = useActiveSpecials();
  const { settings: companySettings } = useCompanySettings();
  const { data: labourNorms = [] } = useLabourNorms();
  const labourRate = standardLabourRate(companySettings.default_hourly_rate);
  const perUnitHours = Number(companySettings.default_install_labour_hours) || 3.5;
  const kitPool = useMemo(() => swappableKits(bundles as any, liveProducts), [bundles, liveProducts]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [activeAreaId, setActiveAreaId] = useState<string | null>(null);
  const [focusAreaId, setFocusAreaId] = useState<string | null>(null);
  const [openAdd, setOpenAdd] = useState<{ key: string; mode: "unit" | "service" | "material" | "favourites" | "selected" } | null>(null);
  const isPhone = useIsPhone();
  // Live client preview (Johan 14 Oct): side pane on >= 1280px, Editor | Client view toggle below that.
  const { user } = useAuth();
  const [previewOpen, setPreviewOpen] = useLivePreviewPref(user?.id ?? null);
  const wide = useIsWideScreen();
  const [narrowTab, setNarrowTab] = useState<"editor" | "client" | "pricelist">("editor");
  if (focusEditorRef) {
    focusEditorRef.current = () => {
      setNarrowTab("editor");
      requestAnimationFrame(() => document.querySelector("[data-quote-editor]")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
  }
  // PDF builder v1 (Johan 16 Oct 22:05, overrides the 15 Oct one-view rule): on wide screens the
  // live preview sits beside the builder and can be hidden; narrow screens still swap views.
  const [isWide, setIsWide] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(min-width: 1280px)").matches);
  const [showPreview, setShowPreview] = useState(() => typeof window === "undefined" || localStorage.getItem("fl-quote-preview") !== "hidden");
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(`(min-width: ${SIDE_PANE_MIN}px)`);
    const on = () => setIsWide(mql.matches);
    mql.addEventListener?.("change", on);
    return () => mql.removeEventListener?.("change", on);
  }, []);
  const toggleSidePreview = () => setShowPreview((v) => { localStorage.setItem("fl-quote-preview", v ? "hidden" : "shown"); return !v; });
  // Price list PDF beside the quote (Johan 27 Oct): same side pane as the preview, admin only (cost prices).
  const { roles: myRoles } = useRole();
  const canPriceList = canSeePriceListPdfs(myRoles);
  const [paneMode, setPaneMode] = useState<"preview" | "pricelist" | "chosen">("preview");
  // Chosen items (Johan 30 Oct): the Visual PDF basket as a list; basket-only edits. Pin floats over the PDF.
  const chosenRefs = useMemo(() => matchChosenToLines(savedPdfBasket, items as any[], areas as any[]), [savedPdfBasket, items, areas]);
  const [chosenPinned, setChosenPinned] = useState(() => { try { return localStorage.getItem(CHOSEN_PIN_OPEN_KEY) === "1"; } catch { return false; } });
  const setPin = (v: boolean) => { setChosenPinned(v); try { localStorage.setItem(CHOSEN_PIN_OPEN_KEY, v ? "1" : "0"); } catch { /* private mode */ } };
  const [priceSheetOpen, setPriceSheetOpen] = useState(false);
  const openPriceList = () => {
    if (!isWide) { setPriceSheetOpen(true); return; }
    if (showPreview && paneMode === "pricelist") { setPaneMode("preview"); return; }
    setPaneMode("pricelist");
    if (!showPreview) toggleSidePreview();
  };
  const qbv = useQbView();
  // Zoom widens the box; the preview refits to it, so text grows and the box scrolls.
  // Phone tab row (builder page) drives this view; report back so the active tab is right.
  useEffect(() => { if (qbv.external && !isWide) setNarrowTab(qbv.view); }, [qbv.external, qbv.view, isWide]);
  useEffect(() => { setQbView({ view: narrowTab }); }, [narrowTab]);
  useEffect(() => () => setQbView({ view: "editor" }), []);
  useEffect(() => { setQbView({ canPriceList }); }, [canPriceList]);
  const clientOpen = !isWide && narrowTab === "client";
  useEffect(() => { if (!clientOpen) return; allowPinchZoom(true); return () => { allowPinchZoom(false); }; }, [clientOpen]);
  const sideBySide = isWide && showPreview;
  const previewActive = isWide ? showPreview : narrowTab === "client";
  const [drafts, setDrafts] = useState<Record<string, { item_name?: string; description?: string | null; unit_price?: number }>>({});
  const [collapsedAreaKeys, setCollapsedAreaKeys] = useState<Set<string>>(new Set());
  const collapseReadyRef = useRef(false);
  const previousLineAreasRef = useRef<Map<string, string>>(new Map());
  const previousAreaKeysRef = useRef<Set<string>>(new Set());



  const topLevel = useMemo(() => items.filter((i) => !i.parent_item_id), [items]);

  // Catalog product images for the sales-card thumb on each line.
  const productIds = useMemo(
    () => [...new Set(topLevel.map((i) => i.product_id).filter(Boolean))] as string[],
    [topLevel],
  );
  const qc = useQueryClient();
  const pendingImages = usePendingProductImages();
  const { data: productImages = EMPTY_PRODUCT_INFO } = useQuery({
    queryKey: ["quote-item-product-info", productIds.sort().join(",")],
    enabled: productIds.length > 0,
    staleTime: 300_000,
    queryFn: async () => {
      const full = `image_url, image_needs_review, image_source_url, ${AC_PRODUCT_FIELDS}`;
      let res = await (supabase.from("supplier_products") as any).select(full).in("id", productIds);
      if (res.error) res = await (supabase.from("supplier_products") as any).select(`image_url, ${AC_PRODUCT_FIELDS}`).in("id", productIds);
      if (res.error) throw res.error;
      return Object.fromEntries((res.data || []).map((p: any) => [p.id, p]));
    },
  });

  const contentLines = useMemo(() => topLevel.map((i) => ({
    ...i,
    ...(i.product_id ? (productImages as Record<string, any>)[i.product_id] ?? {} : {}),
    item_name: i.item_name,
    item_type: i.item_type,
  })), [topLevel, productImages]);
  // One shared, database-deduplicated lookup when a new model enters the quote, independent of preview visibility.
  useQuoteUnitCards(contentLines, { ensure: true });

  // A unit with no photo is looked up once in the background. A reject or a failed try stays put until Find images.
  const missingImageIds = useMemo(() => {
    const ids: string[] = [];
    for (const line of topLevel) {
      if (!line.product_id) continue;
      const product = (productImages as Record<string, any>)[line.product_id];
      if (!product || product.image_url) continue;
      if (product.image_source_url && product.image_needs_review === false) continue;
      const unit = isAcUnitLine(
        { item_name: line.item_name, item_type: line.item_type, is_bundle: (line as any).is_bundle, metadata: line.metadata as any, isLabour: isLabourItem(line) },
        product,
      );
      if (unit) ids.push(line.product_id);
    }
    return [...new Set(ids)].sort();
  }, [topLevel, productImages]);
  const missingImageKey = missingImageIds.join(",");
  useEffect(() => {
    if (!missingImageKey) return;
    let cancelled = false;
    void requestProductImages(missingImageKey.split(",")).then(() => {
      if (!cancelled) void qc.invalidateQueries({ queryKey: ["quote-item-product-info"] });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [missingImageKey, qc]);

  const lineFor = (i: (typeof topLevel)[number]) => ({
    id: i.id,
    name: i.item_name,
    description: i.description,
    quantity: Number(i.quantity || 0),
    unit_price: Number(i.unit_price || 0),
    imageUrl: i.product_id ? (productImages as Record<string, any>)[i.product_id]?.image_url ?? null : null,
    productId: i.product_id ?? null,
    imageNeedsReview: !!(i.product_id && (productImages as Record<string, any>)[i.product_id]?.image_needs_review),
    imagePending: !!(i.product_id && pendingImages.has(i.product_id)),
    installRole: installTag(i)?.role ?? null,
    installUnitId: installTag(i)?.unit_item_id ?? null,
    lengthLabel: qtyUnitLabel(Number(i.quantity || 0), i.metadata as any, Number(i.unit_price || 0)),
    perMetre: isMetreLine(i as any),
    itemNumber: i.item_number ?? null,
    kitBundleId: (i.metadata as any)?.kit?.bundle_id ?? null,
    kitPerMetre: (i.metadata as any)?.kit?.pricing_type === "p/meter",
    kitLength: (i as any).length != null ? Number((i as any).length) : null,
    isService: !!(i.metadata as any)?.catalog_service_id || String(i.item_type || "").toLowerCase() === "service",
    priceEdited: servicePriceEdited(Number(i.unit_price || 0), i.metadata as any),
    isLabour: isLabourItem(i) || !!(i.metadata as any)?.labour,
    labourAuto: (i.metadata as any)?.labour_auto === true,
    acUnitCount: 0,
    isAcUnit: isAcUnitLine({ item_name: i.item_name, item_type: i.item_type, is_bundle: (i as any).is_bundle, metadata: i.metadata as any, isLabour: isLabourItem(i) }, i.product_id ? (productImages as Record<string, any>)[i.product_id] : null),
    showLinePhoto: !isLabourItem(i) && !(i as any).is_bundle && !(i.metadata as any)?.kit && !(i.metadata as any)?.labour && !(i.metadata as any)?.section_note && !(i.metadata as any)?.provisional && (isAcUnitLine({ item_name: i.item_name, item_type: i.item_type, is_bundle: (i as any).is_bundle, metadata: i.metadata as any, isLabour: isLabourItem(i) }, i.product_id ? (productImages as Record<string, any>)[i.product_id] : null) || !!(i as any).image_url || ((i as any).source === "custom" || (i as any).source === "manual") && Number(i.unit_price || 0) > 0),
    isInstallMaterial: !!(i as any).is_bundle || !!(i.metadata as any)?.kit || /^(consumables|installation kit)$/i.test(String(i.item_type || "").trim()),
    displayName: (() => {
      const dl = { item_name: i.item_name, quantity: Number(i.quantity || 0), unit_price: Number(i.unit_price || 0), length: (i as any).length ?? null, metadata: i.metadata as any };
      return kitTitleFromMetadata(dl) ?? shortInstallName(dl);
    })(),
    unitText: qtyLabel({ item_name: i.item_name, quantity: Number(i.quantity || 0), unit_price: Number(i.unit_price || 0), length: (i as any).length ?? null, metadata: i.metadata as any }),
    kitItems: (i.metadata as any)?.kit ? kitContents({ item_name: i.item_name, quantity: 0, length: (i as any).length ?? null, metadata: i.metadata as any }) : null,
    staffNote: margin.visible && lineUnitCostOrNull(i) != null ? `cost ${formatRand(lineUnitCostOrNull(i)!)}` : null,
    // Warn-only (staff): this line's markup differs from the standard. Never blocks save/send; not on the client PDF.
    special: margin.visible ? (() => {
      const m = (i.metadata as any)?.special;
      if (m?.cost != null && m?.end_date) return { cost: Number(m.cost), endDate: String(m.end_date), pdfPath: m.pdf_path ?? null, applied: true, stock: m.stock ?? null };
      const sp = findSpecial(i.product_id ?? null, i.item_number ?? null);
      return sp ? { cost: Number(sp.special_cost), endDate: sp.end_date, pdfPath: sp.specials_pdf_path, applied: false, stock: stockLabel(sp) } : null;
    })() : null,
    priceWarn: margin.visible ? quoteLineDrift(i as any, i.product_id ? liveProducts.find((p) => p.id === i.product_id) : null)?.label ?? null : null,
    priceWarnShort: margin.visible ? quoteLineDrift(i as any, i.product_id ? liveProducts.find((p) => p.id === i.product_id) : null)?.short ?? null : null,
    priceWarnTone: margin.visible ? quoteLineDrift(i as any, i.product_id ? liveProducts.find((p) => p.id === i.product_id) : null)?.tone ?? null : null,
  });

  const editAreas: EstimateEditArea[] = useMemo(() => {
    const grouped: EstimateEditArea[] = areas.map((a) => {
      const areaItems = topLevel.filter((i) => i.area_id === a.id);
      const unitCount = countAcUnits(areaItems.map((i) => ({ ...i, product: i.product_id ? (productImages as Record<string, any>)[i.product_id] : null })));
      return {
      id: a.id, name: a.name,
      labourLines: areaItems.filter(isLabourItem).map((i) => ({ ...lineFor(i), acUnitCount: unitCount })),
      defaultLabourHours: unitCount * perUnitHours,
      lines: areaItems
        .filter((i) => i.area_id === a.id && !isLabourItem(i))
        .sort((x, y) => (x.sort_order || 0) - (y.sort_order || 0))
        .reduce<typeof topLevel>((acc, i, _n, all) => {
          // Install lines sit directly under their unit.
          if (installTag(i) && all.some((u) => u.id === installTag(i)!.unit_item_id)) return acc;
          acc.push(i, ...all.filter((x) => installTag(x)?.unit_item_id === i.id));
          return acc;
        }, [])
        .map(lineFor),
    }});
    // Lines with no area OR an area id that is not on this quote: both are counted, so both must show.
    const orphans = topLevel.filter((i) => !isLabourItem(i) && (!i.area_id || !areas.some((a) => a.id === i.area_id)));
    if (orphans.length > 0) {
      grouped.push({
        id: null,
        name: DEFAULT_SECTION_LABEL,
        lines: orphans.map(lineFor),
      });
    }
    if (grouped.length === 0) grouped.push({ id: null, name: DEFAULT_SECTION_LABEL, lines: [] });
    return grouped;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, topLevel, productImages, pendingImages, margin.visible, perUnitHours]);

  useLayoutEffect(() => {
    if (loading) return;
    const currentAreaKeys = new Set(editAreas.map((area) => area.id ?? "unassigned"));
    const currentLineAreas = new Map<string, string>();
    for (const area of editAreas) {
      const key = area.id ?? "unassigned";
      for (const line of area.lines) currentLineAreas.set(line.id, key);
    }

    if (!collapseReadyRef.current) {
      // Room sections open expanded by default (Johan 2026-09-30); installation materials stay collapsed in EstimateDocument.
      setCollapsedAreaKeys(new Set());
      collapseReadyRef.current = true;
    } else {
      setCollapsedAreaKeys((current) => {
        const next = new Set([...current].filter((key) => currentAreaKeys.has(key)));
        for (const [lineId, key] of currentLineAreas) {
          if (previousLineAreasRef.current.get(lineId) !== key) next.delete(key);
        }
        return next.size === current.size && [...next].every((k) => current.has(k)) ? current : next;
      });
    }
    previousAreaKeysRef.current = currentAreaKeys;
    previousLineAreasRef.current = currentLineAreas;
  }, [editAreas, loading]);

  const withProduct = (i: (typeof topLevel)[number]) => ({ ...i, product: i.product_id ? (productImages as Record<string, any>)[i.product_id] : null });
  const quoteUnitCount = countAcUnits(topLevel.map(withProduct));

  const addJobLabour = async () => {
    if (!(labourRate && labourRate > 0)) { toast({ title: "Set a labour rate", description: "Set the standard labour rate in Billing first." }); return; }
    const hours = defaultLabourHours(quoteUnitCount, perUnitHours);
    const base = labourFields(hours, labourRate, false, true);
    const fields = { ...base, item_name: "Job labour", metadata: { ...base.metadata, labour_scope: "job" } };
    const existing = topLevel.find((i) => isJobLabour(i as any));
    if (existing) await updateItem(existing.id, { ...fields, area_id: null } as any);
    else await addItem({ ...fields, area_id: null, sort_order: Math.max(0, ...items.map((i) => i.sort_order || 0)) + 1, source: "labour" } as any);
    onChanged?.();
  };

  const labourSwitch = useLabourModeSwitch(perUnitHours, (areaId) => countAcUnits(topLevel.filter((i) => i.area_id === areaId).map(withProduct)), onChanged);
  const switchLabourMode = (next: "per_area" | "job") => labourSwitch.switchTo(next);

  const addLabourForArea = async (rawAreaId: string) => {
    const areaId = labourTargetAreaId(labourMode, rawAreaId);
    if (!areaId) { await addJobLabour(); return; }
    if (!(labourRate && labourRate > 0)) { toast({ title: "Set a labour rate", description: "Set the standard labour rate in Billing first." }); return; }
    const areaItems = topLevel.filter((i) => i.area_id === areaId);
    const status = areaLabourStatus(areaItems.map((i) => ({ ...i, product: i.product_id ? (productImages as Record<string, any>)[i.product_id] : null })), perUnitHours);
    let hours = status.defaultHours;
    let auto = hours > 0;
    if (!hours) {
      const service = areaItems.find((i) => String(i.item_type).toLowerCase() === "service" || !!(i.metadata as any)?.catalog_service_id);
      const key = service ? serviceNormKey(service.item_name) : null;
      hours = key ? Number(labourNorms.find((norm) => norm.key === key)?.hours || 0) : 0;
      auto = false;
    }
    const existingZero = status.labourLines.find((line) => Number((line.metadata as any)?.hours ?? line.quantity) <= 0);
    if (existingZero) {
      if (hours > 0) await updateItem(existingZero.id!, labourFields(hours, labourRate, false, auto) as any);
      else document.querySelector<HTMLInputElement>(`[aria-label="Labour hours for ${CSS.escape(areas.find((area) => area.id === areaId)?.name || "")}"]`)?.focus();
      return;
    }
    const fields = labourFields(hours, labourRate, false, auto);
    await addItem({ ...fields, area_id: areaId, sort_order: Math.max(0, ...items.map((i) => i.sort_order || 0)) + 1, source: "labour" } as any);
    onChanged?.();
  };

  const changeLabour = async (id: string, hours: number, rate?: number) => {
    const line = items.find((i) => i.id === id);
    if (!line) return;
    const chosenRate = rate != null && rate > 0 ? rate : Number((line.metadata as any)?.rate ?? line.unit_price ?? labourRate);
    const plan = planLabour(line, hours, labourRate, chosenRate);
    if (!plan.fields) return;
    const job = isJobLabour(line as any);
    await updateItem(id, { ...plan.fields, ...(job ? { item_name: line.item_name || "Job labour" } : {}), metadata: { ...plan.fields.metadata, ...(job ? { labour_scope: "job" } : {}), labour_auto: false } } as any);
    onChanged?.();
  };

  const allowNewArea = () => {
    if (labourMode === "job") return true;
    const last = editAreas.filter((a) => a.id).at(-1);
    if (!last || !areaLabourStatus(topLevel.filter((i) => i.area_id === last.id), perUnitHours).missing) return true;
    // Warning only (Johan 2026-10-13): a new area is always allowed.
    toast({ title: `${last.name} has no labour yet`, description: "Carrying on. Add labour later, or mark the quote Labour included.", action: <ToastAction altText="Add labour" onClick={() => document.getElementById(`area-labour-${last.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>Add labour</ToastAction> });
    return true;
  };


  const subtotal = useMemo(
    () => topLevel.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unit_price || 0), 0),
    [topLevel],
  );
  const discountType = meta?.discount_type ?? null;
  const discountValue = Number(meta?.discount_value ?? 0);
  const discount = discountAmountFor(subtotal, discountType, discountValue);
  const { vatAmount: taxAmount, total } = quoteVatAndTotal(subtotal, discount, vatRate);

  /** The DB trigger only recalcs on line changes, so push totals when the discount moves. */
  const applyDiscount = async (type: string | null, value: number) => {
    await updateQuote({ discount_type: type, discount_value: value } as any);
    const d = discountAmountFor(subtotal, type, value);
    const money = quoteVatAndTotal(subtotal, d, vatRate);
    await supabase
      .from("quotes")
      .update({
        subtotal,
        vat_amount: money.vatAmount,
        total: money.total,
      })
      .eq("id", quoteId);
    onChanged?.();
  };

  const discountControl = (
    <div className="flex items-center gap-2 pt-1">
      <Select
        value={discountType ?? "none"}
        onValueChange={(v) => applyDiscount(v === "none" ? null : v, v === "none" ? 0 : discountValue)}
      >
        <SelectTrigger className="h-8 w-[130px] border-slate-200 bg-white text-xs text-ink">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No discount</SelectItem>
          <SelectItem value="percentage">Discount %</SelectItem>
          <SelectItem value="fixed">Discount R</SelectItem>
        </SelectContent>
      </Select>
      {discountType && (
        <Input
          type="number"
          step="0.01"
          min="0"
          key={`${discountType}-${discountValue}`}
          defaultValue={discountValue}
          onBlur={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v !== discountValue) void applyDiscount(discountType, v);
          }}
          className="h-8 w-24 border-slate-200 bg-white text-right text-xs text-ink"
        />
      )}
    </div>
  );

  const unloaded = serverReady === false && areas.length === 0 && items.length === 0;
  if (unloaded) {
    if (loading || !error) {
      return (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground" data-testid="quote-load-pending">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading this quote…
        </div>
      );
    }
    return (
      <div role="alert" data-testid="quote-load-error" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-6 text-center text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-100">
        <p className="font-semibold">This quote didn't load</p>
        <p className="mt-1 text-sm">Nothing was changed. The saved areas and prices are still there.</p>
        <Button type="button" className="mt-4 bg-[#C2410C] font-semibold text-white hover:bg-[#9A3412]" onClick={() => void refetch()}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {builderEditor && (
        <div role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 print:hidden dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-100" data-pdf-hide data-html2canvas-ignore>
          {builderEditor.name} has this quote open in the builder. Their builder won't save over your changes.
        </div>
      )}
      <RemoveUnitDialog
        open={!!removeUnit}
        linkedCount={removeUnit?.linked.length ?? 0}
        onYes={() => { const r = removeUnit!; setRemoveUnit(null); deleteUnitLine(r.id, r.linked, true); }}
        onNo={() => { const r = removeUnit!; setRemoveUnit(null); deleteUnitLine(r.id, r.linked, false); }}
        onCancel={() => setRemoveUnit(null)}
      />
      {quoteId && meta && <QuoteLockBanner quoteId={quoteId} lockedAt={meta.locked_at} lockedReason={meta.locked_reason} isVariation={meta.is_variation} status={meta.status} summaryLine={meta.variation_summary?.summary_line ?? null} onChanged={() => { void refetch(); onChanged?.(); }} />}
      {quoteId && meta && <div className="flex"><SurveyReportChip quoteId={quoteId} leadId={(meta as any).lead_id ?? null} /></div>}
      {(() => { const editorDoc = (
      <EstimateDocument
          paymentSlot={quoteId && meta && meta.status !== "declined" ? <PaymentPlanPicker quoteId={quoteId} /> : undefined}
          estimateNumber={quoteNumber}
          issueDate={issueDate}
          validUntil={validUntil}
          customerName={customerName}
          customerCompany={customerCompany}
          customerAddress={customerAddress}
          customerEmail={customerEmail}
          customerPhone={customerPhone}
          customerVat={customerVat}
          siteAddress={siteAddress}
          items={[]}
          subtotal={subtotal}
          taxRate={vatRate}
          taxAmount={taxAmount}
          grandTotal={total}
          discountAmount={discount}
          discountLabel={
            discountType === "fixed" ? null : discountType ? `${discountValue}%` : null
          }
          notes={notes}
          termsText={termsText}
          remoteQuote={!!meta?.remote_quote}
          remoteQuoteSource={(meta as any)?.remote_quote_source ?? null}
          quoteCreatedAt={meta?.created_at ?? null}
          companyId={meta?.company_id ?? null}
          editing={{
            onNotesChange: (text) => updateQuote({ notes: text || null } as any),
            areaCreationControl,
            areas: editAreas,
            collapsedAreaKeys,
            onToggleArea: (key) => setCollapsedAreaKeys((current) => {
              const next = new Set(current);
              if (next.has(key)) next.delete(key); else next.add(key);
              return next;
            }),
            selectedLineId,
            onSelectLine: setSelectedLineId,
            onDraft: (id, patch) => { if (previewActive) setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } })); },
            onLineChange: (id, patch) => {
              setDrafts((d) => { if (!d[id]) return d; const { [id]: _drop, ...rest } = d; return rest; });
              const cur = items.find((i) => i.id === id);
              if (cur && isLabourItem(cur)) { void changeLabour(id, patch.quantity ?? Number(cur.quantity), patch.unit_price); return; }
              const display = cur ? lineFor(cur) : null;
              // Per-metre trunking: keep total_price = round(metres × length sell ÷ length, 2).
              if (cur && isMetreLine(cur as any) && (patch.quantity != null || patch.unit_price != null)) {
                const next = { ...cur, ...patch } as any;
                (patch as any).total_price = metreLineTotal(next, Number(next.quantity) || 0);
              }
              if (cur && !isMetreLine(cur as any) && (patch.quantity != null || patch.unit_price != null)) {
                const q = (cur.metadata as any)?.kit?.pricing_type === "p/meter" ? 1 : Number(patch.quantity ?? cur.quantity) || 0;
                (patch as any).total_price = Number((q * (Number(patch.unit_price ?? cur.unit_price) || 0)).toFixed(2));
              }
              // Typed price = per-quote override on this line only (never the catalogue row).
              if (cur && patch.unit_price != null && (cur.metadata as any)?.catalog_service_id) {
                const priced = servicePricePatch(cur, Number(patch.unit_price));
                (patch as any).unit_price = priced.unit_price;
                (patch as any).total_price = priced.total_price;
                (patch as any).metadata = priced.metadata;
              } else if (cur && patch.unit_price != null) {
                const md: any = cur.metadata || {}, c = Number(md.unit_cost ?? md.cost_excl);
                (patch as any).metadata = { ...md, manual_price: true, price_overridden: true, ...(c > 0 ? { markup_percent: Number(((Number(patch.unit_price) / c - 1) * 100).toFixed(2)) } : {}) };
              }
              void updateItem(id, patch as any);
              onChanged?.();
            },
            bracketOptions: BRACKET_OPTIONS.filter((o) => liveProducts.some((p) => p.product_code === o.code)),
            onSwapBracket: (id, code) => {
              const cur = items.find((i) => i.id === id);
              const p = liveProducts.find((x) => x.product_code === code);
              if (!cur || !p) return;
              const qty = Number(cur.quantity) || 1;
              const { unitSell: _u, ...f } = catalogLineFields(p, qty);
              void updateItem(id, { ...f, metadata: { ...(cur.metadata || {}), ...f.metadata, install: (cur.metadata as any)?.install }, total_price: Number((qty * f.unit_price).toFixed(2)) } as any);
              onChanged?.();
            },
            kitOptions: kitPool.map((k) => ({ id: k.id, label: `${kitSizeLabel(k)} kit` })),
            onSwapKit: (id, bundleId) => {
              const cur = items.find((i) => i.id === id);
              const b = kitPool.find((k) => k.id === bundleId);
              if (!cur || !b) return;
              const before = { item_name: cur.item_name, item_number: cur.item_number, description: cur.description, length: cur.length, unit_price: cur.unit_price, total_price: cur.total_price, metadata: cur.metadata };
              const { perMetre: _p, ...patch } = kitSwapPatch(cur as any, b as any);
              void updateItem(id, patch as any);
              onChanged?.();
              toast({
                title: `Kit is now ${kitSizeLabel(b)}`,
                description: `${patch.length} m · ${formatRand(patch.unit_price)} excl. VAT`,
                action: <ToastAction altText="Undo kit swap" onClick={() => { void updateItem(id, before as any); onChanged?.(); }}>Undo</ToastAction>,
              });
            },
            onKitLengthChange: (id, metres) => {
              const cur = items.find((i) => i.id === id);
              if (!cur || !(metres > 0)) return;
              const before = { length: cur.length, unit_price: cur.unit_price, total_price: cur.total_price, metadata: cur.metadata };
              const patch = kitLengthPatch(cur as any, metres);
              void updateItem(id, patch as any);
              onChanged?.();
              toast({
                title: `Kit length ${patch.length} m · ${formatRand(patch.unit_price)} excl. VAT`,
                action: <ToastAction altText="Undo kit length" onClick={() => { void updateItem(id, before as any); onChanged?.(); }}>Undo</ToastAction>,
              });
            },
            onKeepProductImage: (id) => {
              const productId = items.find((i) => i.id === id)?.product_id;
              if (!productId) return;
              void reviewProductImage(productId, "keep").then(() => qc.invalidateQueries({ queryKey: ["quote-item-product-info"] })).catch((err) => toast({ title: "Could not keep the photo", description: err?.message, variant: "destructive" }));
            },
            onRejectProductImage: (id) => {
              const productId = items.find((i) => i.id === id)?.product_id;
              if (!productId) return;
              void reviewProductImage(productId, "reject").then(() => qc.invalidateQueries({ queryKey: ["quote-item-product-info"] })).catch((err) => toast({ title: "Could not reject the photo", description: err?.message, variant: "destructive" }));
            },
            onReplaceProductImage: (id, file) => {
              const productId = items.find((i) => i.id === id)?.product_id;
              if (!productId) return;
              void uploadReplacementImage(productId, file).then(() => {
                void qc.invalidateQueries({ queryKey: ["quote-item-product-info"] });
                toast({ title: "Photo updated" });
              }).catch((err) => toast({ title: "Could not replace the photo", description: err?.message, variant: "destructive" }));
            },
            onReplaceLineImage: (id, file) => {
              const companyId = meta?.company_id;
              if (!companyId) { toast({ title: "Could not add the photo", description: "Missing company.", variant: "destructive" }); return; }
              void uploadQuoteLineImage(id, companyId, file).then(() => {
                void qc.invalidateQueries();
                toast({ title: "Photo added" });
              }).catch((err) => toast({ title: "Could not add the photo", description: err?.message, variant: "destructive" }));
            },
            onDeleteLine: (id) => {
              const cur = items.find((i) => i.id === id);
              const linked = cur && lineFor(cur).isAcUnit ? linkedToUnit(items, id, (x) => installTag(x)?.unit_item_id).map((x) => x.id) : [];
              if (linked.length) { setRemoveUnit({ id, linked }); return; }
              void deleteItem(id);
              if (selectedLineId === id) setSelectedLineId(null);
              onChanged?.();
            },
            onRenameArea: (id, name) => {
              void updateArea(id, { name });
              onChanged?.();
            },
            focusAreaId,
            onNameDefaultArea: async (name) => {
              const created = await addArea(name);
              if (created?.id) {
                // Move any orphan lines into the newly named area.
                for (const i of topLevel.filter((x) => !x.area_id && !isJobLabour(x as any))) {
                  void updateItem(i.id, { area_id: created.id } as any);
                }
                setActiveAreaId(created.id);
                setFocusAreaId(null);
              }
              onChanged?.();
            },
            activeAreaId,
            onSelectArea: setActiveAreaId,
            onAddArea: async (name) => {
              if (!allowNewArea()) return;
              const created = await addArea(name || `Area ${areas.length + 1}`);
              if (created?.id) {
                setActiveAreaId(created.id);
                setFocusAreaId(created.id);
              }
            },
  
            onDeleteArea: async (id) => {
              const area = editAreas.find((a) => a.id === id);
              const count = items.filter((i) => i.area_id === id).length;
              const name = area?.name || "this area";
              const msg = count > 0
                ? `Delete ${name} and its ${count} line${count === 1 ? "" : "s"} (incl. labour)?`
                : `Delete ${name}?`;
              if (!window.confirm(msg)) return;
              if (activeAreaId === id) setActiveAreaId(null);
              const { error } = await trackQuoteWrite(supabase.from("quote_items").delete().eq("area_id", id).eq("quote_id", quoteId));
              if (error) { toast({ title: "Could not delete area lines", description: error.message, variant: "destructive" }); return; }
              await deleteArea(id);
              onChanged?.();
            },
            renderAreaAdd: (areaId) => {
              const key = areaId ?? "unassigned";
              const open = openAdd?.key === key ? openAdd.mode : null;
              const editorProps = {
                targetAreaId: areaId ?? undefined,
                createTargetArea: areaId ? undefined : async () => {
                  if (!allowNewArea()) return null;
                  const created = await addArea(`Area ${areas.length + 1}`);
                  if (!created?.id) return null;
                  return created.id;
                },
                onChanged,
                onAddedToArea: (id: string) => setActiveAreaId(id),
                pdfBasket: pdfBasket ?? savedPdfBasket,
              };
              return (
                <div className="space-y-2" onClick={(event) => event.stopPropagation()} data-area-key={key}>
                  <div className="flex flex-wrap gap-2" data-testid="canonical-add-actions">
                    {([['unit', '+ Add unit'], ['service', '+ Add service'], ['material', '+ Add material'], ['selected', '★ Selected']] as const).map(([mode, label]) => (
                      <Button key={mode} type="button" size="sm" variant="outline" data-solid aria-pressed={open === mode}
                        className={`h-9 rounded-md px-3 text-sm ${mode === "unit" ? "option1-add-unit" : "option1-add-secondary"}`}
                        onClick={() => setOpenAdd(open === mode ? null : { key, mode })}>{label}</Button>
                    ))}
                  </div>
                  {open && <QuoteQuickEditor key={`${key}-${open}`} mode={open} onClose={() => setOpenAdd(null)} {...editorProps} />}
                </div>
              );
            },
            discountControl,
            onMoveLine: (id, areaId) => {
              // A unit carries its install lines with it.
              const source = items.find((i) => i.id === id);
              const kids = items.filter((x) => installTag(x)?.unit_item_id === id);
              for (const x of [source, ...kids]) if (x) void updateItem(x.id, { area_id: areaId } as any);
              onChanged?.();
            },
            onDuplicateLine: async (id, areaId) => {
              const src = items.find((i) => i.id === id);
              if (!src) return;
              const { id: _id, created_at: _c, updated_at: _u, quote_id: _q, ...rest } = src as any;
              const md = { ...(rest.metadata || {}) };
              delete md.install; // the copy is a stand-alone line, not linked to the original unit
              const maxSort = Math.max(0, ...items.filter((i) => i.area_id === areaId).map((i) => Number(i.sort_order) || 0));
              await addItem({ ...rest, metadata: md, area_id: areaId, sort_order: maxSort + 1 } as any);
              onChanged?.();
            },
            onAddLabour: (areaId) => void addLabourForArea(areaId),
            labourRate,
            onLabourChange: (id, hours, rate) => void changeLabour(id, hours, rate),
            onRemoveLabour: (id) => { void deleteItem(id); onChanged?.(); },
            unassignedLabour: unassignedLabourLines(topLevel, areas, labourMode).map(lineFor),
            jobLabour: labourMode === "job"
              ? { lines: jobModeLabourLines(topLevel, areas).map((i) => ({ ...lineFor(i), acUnitCount: quoteUnitCount })), defaultHours: defaultLabourHours(quoteUnitCount, perUnitHours), onAdd: () => void addJobLabour() }
              : undefined,
            labourModeToggle: (
              <LabourModeSwitch className="my-3" checked={labourMode === "job"} disabled={labourSwitch.busy} onChange={(job) => void switchLabourMode(job ? "job" : "per_area")} />
            ),
          }}
        />
        );
      const preview = (
        <LiveClientPreview
          quoteId={quoteId}
          companyId={meta?.company_id ?? null}
          quoteNumber={quoteNumber}
          issueDate={issueDate}
          validUntil={validUntil}
          customerName={customerName}
          customerCompany={customerCompany}
          customerAddress={customerAddress}
          customerEmail={customerEmail}
          customerPhone={customerPhone}
          customerVat={customerVat}
          siteAddress={siteAddress}
          vatRate={vatRate}
          notes={notes}
          termsText={termsText}
          remoteQuote={!!meta?.remote_quote}
          remoteQuoteSource={(meta as any)?.remote_quote_source ?? null}
          quoteCreatedAt={meta?.created_at ?? null}
          items={items}
          areas={areas}
          discountType={discountType}
          discountValue={discountValue}
          drafts={drafts}
          className="rounded-md ring-1 ring-slate-200 shadow-sm"
        />
      );
      const previewNode = onDocumentPress ? (
        <PreviewClickSurface enabled label="Quote options" testId="quote-preview-surface" onOpen={onDocumentPress}>
          {preview}
        </PreviewClickSurface>
      ) : preview;
      const editorNode = (
        <div data-quote-editor className="relative min-w-0">
          <div className="min-w-0" {...(readOnly ? ({ inert: "" } as Record<string, unknown>) : {})}>{editorDoc}</div>
          {readOnly && onDocumentPress ? (
            <button type="button" className="absolute inset-0 z-10 cursor-pointer border-0 bg-transparent p-0 print:hidden" aria-label="Quote options" data-testid="quote-locked-surface" data-html2canvas-ignore data-pdf-hide onClick={onDocumentPress} />
          ) : null}
        </div>
      );
      return (
        <div data-testid="live-preview-layout" className="fl-builder" data-side-by-side={sideBySide ? "true" : "false"}>
          <div className={`fl-builder-bar ${isWide || narrowTab === "client" ? "sticky top-2 z-20" : ""} mb-3 flex flex-wrap items-center justify-end gap-2 print:hidden`} data-html2canvas-ignore data-pdf-hide>
            <span className="mr-auto" aria-hidden />
            {(isWide || narrowTab === "client") && <DocumentStyleSwitch companyId={meta?.company_id ?? null} onPicked={() => { if (isWide) setShowPreview(true); else setNarrowTab("client"); }} />}
            {canPriceList && !(qbv.external && !isWide) && (
              <Button type="button" size="sm" variant="outline" className="fl-preview-toggle h-9 rounded-full px-4 text-xs font-semibold"
                data-testid="pricelist-toggle" aria-pressed={isWide ? sideBySide && paneMode === "pricelist" : priceSheetOpen} onClick={openPriceList}>
                Price list
              </Button>
            )}
            {isWide ? (
              <Button type="button" size="sm" variant="outline" className="fl-preview-toggle h-9 rounded-full px-4 text-xs font-semibold"
                data-testid="live-preview-toggle" aria-pressed={showPreview} onClick={() => { if (!showPreview) setPaneMode("preview"); toggleSidePreview(); }}>
                {showPreview ? "Hide preview" : "Show preview"}
              </Button>
            ) : qbv.external ? null : (
              <Button type="button" size="sm" variant="outline" className="fl-preview-toggle h-9 rounded-full px-4 text-xs font-semibold"
                data-testid="live-preview-toggle" aria-pressed={narrowTab === "client"}
                onClick={() => setNarrowTab(narrowTab === "editor" ? "client" : "editor")}>
                {narrowTab === "editor" ? "Show client view" : "Back to builder"}
              </Button>
            )}
          </div>
          {isWide && canPriceList && sideBySide && paneMode === "pricelist" && chosenPinned && (
            <FloatingSelectedItems persistKey={CHOSEN_PIN_POS_KEY} title={`Chosen items`} onClose={() => setPin(false)}
              pdfSelection={{ selectedFromPdf: savedPdfBasket, setSelectedFromPdf: (v: any) => saveChosenBasket(typeof v === "function" ? v(savedPdfBasket) : v), handleSelectProduct: () => {}, updateSelectedItem: () => {} }}>
              <ChosenItemsList compact basket={savedPdfBasket} onChange={saveChosenBasket} refs={chosenRefs} />
            </FloatingSelectedItems>
          )}
          {isWide ? (
            <div className={sideBySide ? "grid grid-cols-[minmax(0,1fr)_minmax(340px,44%)] xl:grid-cols-[minmax(0,1fr)_minmax(380px,46%)] gap-4 items-start" : ""}>
              {editorNode}
              {sideBySide && (
                <aside className="fl-preview-pane sticky top-14 max-h-[calc(100vh-4.5rem)] overflow-auto rounded-2xl p-3 print:hidden" data-html2canvas-ignore data-pdf-hide data-testid="live-preview-pane">
                  <div className="fl-pane-head mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
                    {canPriceList ? (
                      <div role="tablist" className="inline-flex rounded-full p-0.5 ring-1 ring-slate-200" data-testid="pane-switch">
                        {(["preview", "pricelist", "chosen"] as const).map((m) => (
                          <button key={m} type="button" role="tab" aria-selected={paneMode === m} onClick={() => setPaneMode(m)}
                            className={`rounded-full px-3 py-1 text-xs ${paneMode === m ? "bg-[var(--fl-b1,#136386)] text-white" : "opacity-70"}`}>
                            {m === "preview" ? "Preview" : m === "pricelist" ? "Price list" : `Chosen (${savedPdfBasket.length})`}
                          </button>
                        ))}
                      </div>
                    ) : <span>Live client view</span>}
                    {paneMode === "preview" && <span className="text-xs font-normal opacity-70">Updates as you type</span>}
                    {canPriceList && paneMode === "pricelist" && (
                      <button type="button" data-testid="chosen-pin-toggle" aria-pressed={chosenPinned} onClick={() => setPin(!chosenPinned)}
                        className="fl-preview-toggle rounded-full border px-3 py-1 text-xs font-semibold"><Pin className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />{chosenPinned ? "Hide chosen" : "Chosen on PDF"}</button>
                    )}
                    {canPriceList && paneMode === "chosen" && <span className="text-xs font-normal opacity-70">From the price list · tap to jump</span>}
                  </div>
                  {canPriceList && paneMode === "pricelist" ? <PriceListPane />
                    : canPriceList && paneMode === "chosen" ? <ChosenItemsList basket={savedPdfBasket} onChange={saveChosenBasket} refs={chosenRefs} />
                    : previewNode}
                </aside>
              )}
            </div>
          ) : (
            <>
              <div className={narrowTab === "editor" ? "" : "hidden"}>{editorNode}</div>
              {narrowTab === "pricelist" && canPriceList && (
                <div data-testid="pricelist-inline"><PriceListPane heightClass="h-[calc(100dvh-12rem)]" /></div>
              )}
              {narrowTab === "client" && (
                <div data-testid="client-zoom">
                  <div className="overflow-auto [touch-action:pan-x_pan-y_pinch-zoom]">
                    <div data-testid="client-zoom-body">{previewNode}</div>
                  </div>
                </div>
              )}
              {canPriceList && (
                <PriceListSheet open={priceSheetOpen} onOpenChange={setPriceSheetOpen} phone={isPhone} />
              )}
            </>
          )}
        </div>
      );
      })()}

      {!hideClientNote && <ClientNoteBox onChanged={onChanged} />}
      {!hideClientNote && quoteId && <QuoteSitePhotosEditor quoteId={quoteId} />}
      {!hideClientNote && quoteId && <QuoteDocumentsBox quoteId={quoteId} companyId={(meta as any)?.company_id ?? null} />}
      {!hideClientNote && quoteId && <QuoteDrawingsBox quoteId={quoteId} companyId={(meta as any)?.company_id ?? null} />}

      {margin.visible && (
        <div className="print:hidden" data-html2canvas-ignore>
          <PricingChecksRow settings={margin.settings} discount={discount} onApplyDiscount={applyDiscount} />
        </div>
      )}
      {margin.visible && (
        <StaffMarginCard items={topLevel} selectedId={selectedLineId} areas={areas} discount={discount} settings={margin.settings} quoteId={quoteId} splits={margin.splits} />
      )}
      {margin.visible && <SalespersonHistoryLine quoteId={quoteId} />}
    </div>
  );
}
