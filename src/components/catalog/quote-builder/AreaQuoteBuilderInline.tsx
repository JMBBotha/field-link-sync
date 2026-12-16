import { applyCategoryRatesToAreas, draftSafeAreas } from "@/utils/repriceAreas";
import { canMergeRepick, freshProduct } from "@/lib/priceGuard";
import { subscribeQuoteMarkupRates, getQuoteMarkupRatesSnapshot } from "@/lib/pricing";
import { costPerMetreOf } from "@/lib/pricing";
/**
 * Inline (non-modal) version of the Area Quote Builder wizard.
 * Renders the same stepper + steps + footer but as a permanent panel
 * that fills its parent container.
 */

import { useState, useCallback, useMemo, useEffect, useRef, useSyncExternalStore } from "react";
import type { PdfSelectionHandlers } from "@/types/pdfSelection";
import { ChevronLeft, ChevronRight, Check, Save, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { computeLineTotal, resolvePricingUnit } from "@/lib/pricingUnits";
import { hapticTap } from "@/lib/haptics";
import { buildKitMaterial, kitBasketFields } from "./kitLine";
import { planStandardInstall, installBasketItem } from "@/lib/mandy/quoteOps";
import { useInstallTemplates } from "@/hooks/useInstallTemplates";
import type { PaletteProduct, Basket, BasketItem } from "../QuoteBuilderTab";
import type { QuoteArea, AreaACUnit, AreaConsumable, AreaMaterial } from "./quoteWizardTypes";
import { WIZARD_STEPS, computeAreaSubtotal, createEmptyArea, detectBTU } from "./quoteWizardTypes";
import AreaDefinitionStep from "./wizard/AreaDefinitionStep";
import ACSelectionStep from "./wizard/ACSelectionStep";
import PricingStep from "./wizard/PricingStep";
import { TimeAllocationStep } from "./wizard/TimeAllocationStep";
import AreaReviewStep from "./wizard/AreaReviewStep";
import type { AreaReviewSummary } from "@/utils/areaReviewTotals";
import { formatRand } from "@/utils/formatRand";

interface PaletteBundle {
  id: string;
  name: string;
  description: string | null;
  bundle_type: string | null;
  items: any[];
}

interface Props {
  products: PaletteProduct[];
  bundles: PaletteBundle[];
  onSave: (baskets: Basket[]) => void;
  onPdfSearch?: (term: string) => void;
  onAreasChange?: (areas: QuoteArea[]) => void;
  /** Ref that parent can use to push products into the builder */
  onAddProductRef?: React.MutableRefObject<((product: PaletteProduct, opts?: { append?: boolean }) => void) | null>;
  /** Ref that parent can use to drop a product into a specific area by id */
  onDropProductToAreaRef?: React.MutableRefObject<((areaId: string, product: PaletteProduct, opts?: { append?: boolean }) => void) | null>;
  /** Ref that parent can use to drop a bundle into a specific area by id */
  onDropBundleToAreaRef?: React.MutableRefObject<((areaId: string, bundle: any) => void) | null>;
  /** Ref that parent can use to add a new area */
  onAddAreaRef?: React.MutableRefObject<(() => void) | null>;
  /** Ref that parent can use to apply a template (replaces all areas) */
  onApplyTemplateRef?: React.MutableRefObject<((zoneNames: string[]) => void) | null>;
  /** Ref that parent can use to clear all areas */
  onClearAllRef?: React.MutableRefObject<(() => void) | null>;
  pdfSelection?: PdfSelectionHandlers;
  /** Seed areas from an existing quote so the wizard reflects real DB items
   *  instead of an empty "Additional Items/Services" placeholder. */
  initialAreas?: QuoteArea[] | null;
  /** Real, persisted "Generate Quote" action forwarded to the Pricing step,
   *  so the wizard's own button always saves against the actual selected
   *  client and opens the correct send-to-client PDF flow — instead of the
   *  step building its own disconnected, client-only quote/PDF. */
  onGenerateQuote?: () => void;
  generating?: boolean;
  /** Shared per-area + quote totals (same as header / Visual PDF summary, incl. labour) for Pricing, Review and the footer. */
  reviewSummary?: AreaReviewSummary;
}

const DRAFT_STORAGE_KEY = "quote-builder-draft";

function saveDraftToStorage(areas: QuoteArea[], step: number) {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ areas: draftSafeAreas(areas), step, savedAt: Date.now() }));
  } catch { /* ignore */ }
}

function loadDraftFromStorage(): { areas: QuoteArea[]; step: number } | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.areas?.length > 0 && parsed.areas.some(hasAreaContent)) return parsed;
  } catch { /* corrupted */ }
  return null;
}

function clearDraftStorage() {
  try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch { /* ignore */ }
}

function hasAreaContent(area: QuoteArea): boolean {
  return (
    area.acUnits.length > 0 ||
    area.materials.length > 0 ||
    area.brackets.length > 0 ||
    area.consumables.length > 0
  );
}

export default function AreaQuoteBuilderInline({ products, bundles, onSave, onPdfSearch, onAreasChange, onAddProductRef, onDropProductToAreaRef, onDropBundleToAreaRef, onAddAreaRef, onApplyTemplateRef, onClearAllRef, pdfSelection, initialAreas, onGenerateQuote, generating, reviewSummary }: Props) {
  const [currentStep, setCurrentStep] = useState(0);
  const { templates: installTemplates } = useInstallTemplates();
  const [areas, setAreas] = useState<QuoteArea[]>(() => {
    if (initialAreas && initialAreas.length > 0) return initialAreas;
    const draft = loadDraftFromStorage();
    if (draft) return draft.areas;
    return [];
  });

  // Hydrate from parent-provided areas exactly once when they arrive
  // (i.e. after the quote finishes loading from the DB).
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current) return;
    if (!initialAreas || initialAreas.length === 0) return;
    hydratedRef.current = true;
    setAreas(initialAreas);
  }, [initialAreas]);

  // Load draft step on mount
  const initialised = useRef(false);
  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    const draft = loadDraftFromStorage();
    if (draft && !hydratedRef.current) {
      setCurrentStep(draft.step);
      toast.info("Draft restored from last session");
    }
  }, []);

  // Reprice existing area lines when the user edits Units % / Materials %.
  const rateSnap = useSyncExternalStore(subscribeQuoteMarkupRates, getQuoteMarkupRatesSnapshot);
  const lastRateEditRef = useRef(rateSnap.editSeq);
  useEffect(() => {
    if (rateSnap.editSeq === lastRateEditRef.current) return;
    lastRateEditRef.current = rateSnap.editSeq;
    if (rateSnap.rates) {
      const rates = rateSnap.rates;
      setAreas((prev) => applyCategoryRatesToAreas(prev, rates));
    }
  }, [rateSnap]);

  // Notify parent of area changes
  useEffect(() => {
    onAreasChange?.(areas);
  }, [areas, onAreasChange]);

  // External product add: routes product to the first area based on category
  const handleExternalProductAdd = useCallback((product: PaletteProduct, opts?: { append?: boolean }) => {
    setAreas((prev) => {
      const working = prev.length > 0 ? prev : [createEmptyArea("Additional Items/Services")];
      const targetArea = working[0];
      const isAC = product.product_category === "Air Conditioning" || (product.category || "").toLowerCase().includes("air conditioning");
      
      if (isAC) {
        const btu = detectBTU(product);
        const newUnit: AreaACUnit = { id: crypto.randomUUID(), product: freshProduct(product), btu, quantity: 1 };
        return working.map((a, i) => i === 0 ? { ...a, acUnits: opts?.append ? [...a.acUnits, newUnit] : [newUnit] } : a);
      } else {
        const existing = targetArea.consumables.find((c) => c.product.id === product.id && canMergeRepick(c.product, product));
        if (existing) {
          return working.map((a, i) => i === 0 ? {
            ...a,
            consumables: a.consumables.map((c) => c === existing ? { ...c, quantity: c.quantity + 1 } : c)
          } : a);
        }
        const newConsumable: AreaConsumable = { id: crypto.randomUUID(), product: freshProduct(product), quantity: 1 };
        return working.map((a, i) => i === 0 ? { ...a, consumables: [...a.consumables, newConsumable] } : a);
      }
    });
    toast.success(`Added ${product.short_name || product.product_code} to ${areas[0]?.name || "Additional Items/Services"}`);
  }, [areas]);

  // Drop a bundle into a specific area by ID (used by DnD from palette)
  const handleDropBundleToArea = useCallback((areaId: string, bundle: any) => {
    setAreas((prev) => {
      return prev.map((a) => {
        if (a.id !== areaId) return a;

        // Idempotent: drop every previously bundle-generated line first.
        const cleanMaterials = (a.materials || []).filter((m) => !m.fromBundle);
        const cleanConsumables = (a.consumables || []).filter((c) => !c.fromBundle);
        // ONE collapsed kit line priced exactly like the palette
        // (per-metre sell × length, default 1 m). See kitLine.ts.
        const newMaterials: AreaMaterial[] = [buildKitMaterial(bundle)];
        const newConsumables: AreaConsumable[] = [];

        return {
          ...a,
          appliedBundleId: bundle.id,
          materials: [...cleanMaterials, ...newMaterials],
          consumables: [...cleanConsumables, ...newConsumables],
        };
      });
    });
    // Switch to AC Units step so user can see the dropped items
    setCurrentStep(1);
    const targetArea = areas.find((a) => a.id === areaId);
    toast.success(`Applied "${bundle.name}" to ${targetArea?.name || "area"}`);
  }, [areas]);

  // Drop a product into a specific area — also switch to AC Units step
  const handleDropProductToArea = useCallback((areaId: string, product: PaletteProduct, opts?: { append?: boolean }) => {
    const isAC = product.product_category === "Air Conditioning" || (product.category || "").toLowerCase().includes("air conditioning");
    setAreas((prev) => {
      return prev.map((a) => {
        if (a.id !== areaId) return a;
        if (isAC) {
          const btu = detectBTU(product);
          const newUnit: AreaACUnit = { id: crypto.randomUUID(), product: freshProduct(product), btu, quantity: 1 };
          return { ...a, acUnits: opts?.append ? [...a.acUnits, newUnit] : [newUnit] };
        } else {
          const existing = a.consumables.find((c) => c.product.id === product.id && canMergeRepick(c.product, product));
          if (existing) {
            return { ...a, consumables: a.consumables.map((c) => c === existing ? { ...c, quantity: c.quantity + 1 } : c) };
          }
          const newConsumable: AreaConsumable = { id: crypto.randomUUID(), product: freshProduct(product), quantity: 1 };
          return { ...a, consumables: [...a.consumables, newConsumable] };
        }
      });
    });
    // Switch to AC Units step so user can see the dropped items
    setCurrentStep(1);
    const targetArea = areas.find((a) => a.id === areaId);
    toast.success(`Added ${product.short_name || product.product_code} to ${targetArea?.name || "area"}`);
  }, [areas]);

  // Add a new area from the header button
  const handleAddArea = useCallback(() => {
    const newName = `Room ${areas.length + 1}`;
    setAreas((prev) => [...prev, createEmptyArea(newName)]);
    setCurrentStep(0); // Go to Areas step so user can see it
    toast.success(`Added "${newName}"`);
  }, [areas.length]);

  // Apply a zone template (replaces all areas)
  const handleApplyTemplate = useCallback((zoneNames: string[]) => {
    setAreas(zoneNames.map((name) => createEmptyArea(name)));
    setCurrentStep(0);
    toast.success(`Applied template with ${zoneNames.length} areas`);
  }, []);

  // Clear all areas
  const handleClearAll = useCallback(() => {
    setAreas([]);
    setCurrentStep(0);
  }, []);

  // Expose methods to parent via refs
  useEffect(() => {
    if (onAddProductRef) onAddProductRef.current = handleExternalProductAdd;
    if (onDropProductToAreaRef) onDropProductToAreaRef.current = handleDropProductToArea;
    if (onDropBundleToAreaRef) onDropBundleToAreaRef.current = handleDropBundleToArea;
    if (onAddAreaRef) onAddAreaRef.current = handleAddArea;
    if (onApplyTemplateRef) onApplyTemplateRef.current = handleApplyTemplate;
    if (onClearAllRef) onClearAllRef.current = handleClearAll;
    return () => {
      if (onAddProductRef) onAddProductRef.current = null;
      if (onDropProductToAreaRef) onDropProductToAreaRef.current = null;
      if (onDropBundleToAreaRef) onDropBundleToAreaRef.current = null;
      if (onAddAreaRef) onAddAreaRef.current = null;
      if (onApplyTemplateRef) onApplyTemplateRef.current = null;
      if (onClearAllRef) onClearAllRef.current = null;
    };
  }, [onAddProductRef, onDropProductToAreaRef, onDropBundleToAreaRef, onAddAreaRef, onApplyTemplateRef, onClearAllRef, handleExternalProductAdd, handleDropProductToArea, handleDropBundleToArea, handleAddArea, handleApplyTemplate, handleClearAll]);

  const handleSaveDraft = useCallback(() => {
    saveDraftToStorage(areas, currentStep);
    hapticTap("medium");
    toast.success("Draft saved");
  }, [areas, currentStep]);

  const canNext = useMemo(() => {
    if (currentStep === 0) return areas.length > 0 && areas.every((a) => a.name.trim().length > 0);
    if (currentStep === 1) return areas.every((a) => a.acUnits.length > 0);
    return true;
  }, [currentStep, areas]);

  const goNext = useCallback(() => {
    if (currentStep < WIZARD_STEPS.length - 1 && canNext) {
      setCurrentStep((s) => s + 1);
      hapticTap("medium");
    }
  }, [currentStep, canNext]);

  const goBack = useCallback(() => {
    if (currentStep > 0) {
      setCurrentStep((s) => s - 1);
      hapticTap("light");
    }
  }, [currentStep]);

  const handleSave = useCallback(() => {
    const baskets: Basket[] = [];
    for (const area of areas) {
      // Standard install per AC unit — the SAME shared rule as the estimate page, Mandy and the builder.
      const rid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const hasKit = area.materials.some((m) => !!kitBasketFields(m).isBundle && !m.install);
      const unitItems: BasketItem[] = [];
      let firstUnit: { key: string; tpl: string | null } | null = null;
      for (const u of area.acUnits) {
        // Saved units keep their id as key so their existing install lines stay linked.
        const unitKey = u.fromSaved ? u.id : `${u.product.id}-${rid()}`;
        unitItems.push({ instanceId: unitKey, product: u.product, quantity: u.quantity });
        if (u.fromSaved) continue;
        const plan = planStandardInstall(u.product, installTemplates, bundles as any, products);
        if (!plan.template) continue;
        firstUnit = firstUnit || { key: unitKey, tpl: plan.template.id };
        if (plan.kitBundle && !hasKit) {
          const km = buildKitMaterial(plan.kitBundle as any, plan.kitLength);
          unitItems.push({
            instanceId: `${unitKey}-kit`, product: km.product, quantity: km.pricingMode === "unit" ? km.unitQuantity : 1,
            ...(km.pricingMode === "length" ? { length: km.adjustedLength } : {}), ...kitBasketFields(km),
            install: { unitKey, role: "piping_kit", template_id: plan.template.id },
          });
        }
        for (const l of plan.lines) unitItems.push(installBasketItem(l, unitKey, plan.template.id));
        if (plan.notes.length) toast.info(plan.notes.join(". "));
      }
      const allItems: BasketItem[] = [
        ...unitItems,
        ...area.materials.map((m) => {
          const kf = kitBasketFields(m);
          return {
            instanceId: `${m.product.id}-${rid()}`,
            product: m.product,
            quantity: m.pricingMode === "unit" ? m.unitQuantity : 1,
            ...(m.pricingMode === "length" ? { length: m.adjustedLength } : {}),
            ...kf,
            // An existing wizard kit becomes the (single) unit's install kit.
            ...(m.install ? { install: m.install } : kf.isBundle && firstUnit && area.acUnits.length === 1 ? { install: { unitKey: firstUnit.key, role: "piping_kit" as const, template_id: firstUnit.tpl } } : {}),
          };
        }),
        ...area.consumables.map((c) => ({
          instanceId: `${c.product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          product: c.product,
          quantity: c.quantity,
          ...(c.install ? { install: c.install } : {}),
        })),
      ];
      if (allItems.length > 0) {
        baskets.push({ id: `basket-${Date.now()}-${area.id}`, name: area.name, items: allItems });
      }
    }
    onSave(baskets);
    clearDraftStorage();
    setCurrentStep(0);
    setAreas([]);
    toast.success("Quote areas added successfully");
  }, [areas, onSave, installTemplates, bundles, products]);

  const stepContent = useMemo(() => {
    const props = { areas, onAreasChange: setAreas };
    switch (currentStep) {
      case 0: return <AreaDefinitionStep {...props} />;
      case 1: return <ACSelectionStep {...props} products={products} bundles={bundles} onPdfSearch={onPdfSearch} />;
      case 2: return <PricingStep {...props} onGenerateQuote={onGenerateQuote} generating={generating} summary={reviewSummary} />;
      case 3: return <TimeAllocationStep {...props} />;
      case 4: return <AreaReviewStep {...props} summary={reviewSummary} />;
      default: return null;
    }
  }, [currentStep, areas, products, bundles, onPdfSearch, onGenerateQuote, generating, reviewSummary]);

  const grandTotal = useMemo(() => areas.reduce((s, a) => s + computeAreaSubtotal(a), 0), [areas]);

  return (
    <div className="flex flex-col h-full min-h-0 bg-card rounded-lg overflow-hidden relative">
      {/* PDF import button */}
      {pdfSelection && pdfSelection.selectedFromPdf.length > 0 && (
        <div className="flex justify-end px-4 pt-3">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => {
              for (const item of pdfSelection.selectedFromPdf) {
                const match = products.find((p) => p.product_code === item.code);
                if (match) handleExternalProductAdd(match);
              }
              toast.success(`Imported ${pdfSelection.selectedFromPdf.length} selected items`);
            }}
          >
            <Download className="h-3.5 w-3.5" />
            Import {pdfSelection.selectedFromPdf.length} Selected
          </Button>
        </div>
      )}

      {/* Stepper */}
      <div className="flex items-center gap-1 px-4 py-2 border-b overflow-x-auto shrink-0">
        {WIZARD_STEPS.map((step, i) => (
          <button
            key={i}
            className={cn(
              "flex items-center gap-1.5 px-2 py-1.5 rounded text-xs transition-colors whitespace-nowrap min-h-[36px] sm:min-h-[28px]",
              i === currentStep && "bg-[#29A9E1] text-[#2B3138] dark:bg-primary dark:text-primary-foreground font-medium",
              i < currentStep && "text-primary cursor-pointer hover:bg-accent",
              i > currentStep && "text-muted-foreground"
            )}
            onClick={() => i < currentStep && setCurrentStep(i)}
            disabled={i > currentStep}
          >
            <span className={cn(
              "flex items-center justify-center h-5 w-5 rounded-full text-xs font-bold border shrink-0",
              i === currentStep && "bg-primary-foreground text-primary border-transparent",
              i < currentStep && "bg-[#29A9E1] text-[#2B3138] dark:bg-primary dark:text-primary-foreground border-transparent",
              i > currentStep && "border-muted-foreground/30"
            )}>
              {i < currentStep ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span className={cn("hidden sm:inline", i === currentStep && "inline")}>{step.label}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-[5px] py-4 min-h-0">
        {stepContent}
        {currentStep !== 0 && <div className="mt-4"><AreaDefinitionStep areas={areas} onAreasChange={setAreas} controlsOnly /></div>}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-4 py-3 border-t shrink-0 bg-card text-foreground">
        <div className="flex items-center gap-2">
          <div className="text-xs text-muted-foreground hidden sm:block">
            {areas.length > 0 && `${areas.length} area${areas.length !== 1 ? "s" : ""} · ${reviewSummary ? `${formatRand(reviewSummary.totals.total)} incl. VAT` : formatRand(grandTotal)}`}
          </div>
          {areas.length > 0 && (
            <Button variant="ghost" size="sm" className="h-8 text-xs gap-1" onClick={handleSaveDraft}>
              <Save className="h-3 w-3" /> Save Draft
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="min-h-[44px] sm:min-h-0" onClick={goBack} disabled={currentStep === 0}>
            <ChevronLeft className="h-4 w-4 mr-1" /> Back
          </Button>
          {currentStep === WIZARD_STEPS.length - 1 ? (
            <Button size="sm" className="min-h-[44px] sm:min-h-0" onClick={handleSave} disabled={areas.length === 0}>
              Add to Quote
            </Button>
          ) : (
            <Button size="sm" className="min-h-[44px] sm:min-h-0" onClick={goNext} disabled={!canNext}>
              Next <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
