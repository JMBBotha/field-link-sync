import { stockLabel } from "@/lib/specials";
import { useState, useContext, createContext } from "react";
import { Plus, Trash2, Minus, Package, Ruler, ChevronDown, ChevronRight, AlertTriangle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { getCategoryIcon, getCategoryBg } from "@/components/catalog/quote-builder/ProductPalette";
import { getProductDisplayName } from "@/components/catalog/quote-builder/productDisplayUtils";
import ProductInfoDialog from "@/components/shared/ProductInfoDialog";
import BundleItemsPopover from "@/components/catalog/quote-builder/BundleItemsPopover";
import type { BasketItem } from "@/components/catalog/QuoteBuilderTab";
import { getEffectiveUnitPrices } from "@/components/catalog/QuoteBuilderTab";
import { normalizeMarkupPercent, resolveProductMarkupPercent } from "@/lib/pricing";
import { lineMarkupPercent, calculateBasketItemCost, calculateBasketItemSell } from "@/utils/quoteBasketTotals";
import { markupDrift, standardMarkupFor } from "@/lib/priceGuard";
import { formatRand as formatZAR } from "@/utils/formatRand";
import { useActiveSpecials } from "@/hooks/useActiveSpecials";
import { SpecialChip } from "@/components/specials/SpecialsUi";
import {
  resolvePricingUnit,
  computeLineTotal,
  formatUnitPrice,
  qtyInputProps,
  sanitizeQty,
  formatQty,
  stepQty,
} from "@/lib/pricingUnits";


/** Warn-only chip: the line's markup differs from the standard. Never blocks save/send. */
const WARN_TONE_CLASS: Record<string, string> = {
  green: "border-green-500 bg-green-50 text-green-800 dark:border-emerald-400/50 dark:bg-emerald-500/15 dark:text-emerald-200",
  orange: "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-400/50 dark:bg-amber-500/15 dark:text-amber-100",
  red: "border-red-500 bg-red-50 text-red-800 dark:border-red-400/50 dark:bg-red-500/15 dark:text-red-200",
};
const WarnChip = ({ label, short, tone }: { label: string; short?: string | null; tone?: string | null }) => (
  <Badge variant="outline" data-testid="markup-warn" data-tone={tone ?? "orange"} title={label} className={`text-xs px-1 py-0 h-3.5 shrink-0 truncate max-w-[220px] ${WARN_TONE_CLASS[tone ?? "orange"] ?? WARN_TONE_CLASS.orange}`}>{tone === "green" ? <Check className="inline-block h-3 w-3 mr-0.5 shrink-0" strokeWidth={1.5} aria-hidden="true" /> : <AlertTriangle className="inline-block h-3 w-3 mr-0.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />} {short ?? label}</Badge>
);

interface SharedBasketItemProps {
  item: BasketItem;
  isCompact?: boolean;
  onRemove: () => void;
  onUpdateQuantity: (qty: number) => void;
  onUpdateLength: (length: number) => void;
}

const formatQty1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Collapsible bundle card — shared between admin and agent builders */
export function CollapsibleBundleCard({
  item,
  onRemove,
  onUpdateQuantity,
  onUpdateLength,
}: SharedBasketItemProps) {
  const [bundleExpanded, setBundleExpanded] = useState(false);
  const bundleUnitPx = item.bundleUnitPrice || 0;
  const isBundleLength = item.bundlePricingType === "p/meter";
  const multiplier = isBundleLength ? (item.length || 1) : item.quantity;
  const sliderMin = isBundleLength ? 0.5 : 1;
  const sliderMax = isBundleLength ? 60 : 50;
  const sliderStep = isBundleLength ? 0.5 : 1;
  const bundleDisplayPrice = multiplier * bundleUnitPx;
  // Audit trail: blended kit markup from real kit cost vs sell (display only).
  const kitCost = calculateBasketItemCost(item);
  const kitMarkup = Math.round(lineMarkupPercent(item));
  const kitWarn = markupDrift(calculateBasketItemSell(item), kitCost, standardMarkupFor(null, true), item.quantity);

  const decrement = () =>
    isBundleLength
      ? onUpdateLength(Math.max(sliderMin, multiplier - sliderStep))
      : onUpdateQuantity(Math.max(sliderMin, multiplier - sliderStep));
  const increment = () =>
    isBundleLength
      ? onUpdateLength(Math.min(sliderMax, multiplier + sliderStep))
      : onUpdateQuantity(Math.min(sliderMax, multiplier + sliderStep));
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    if (!isNaN(v)) {
      const clamped = Math.max(sliderMin, Math.min(sliderMax, v));
      isBundleLength ? onUpdateLength(clamped) : onUpdateQuantity(clamped);
    }
  };

  return (
    <div className="rounded border bg-accent/30 dark:bg-accent/10 overflow-hidden">
      {/* Collapsed header row */}
      <div className="flex items-center gap-1.5 p-1.5 text-xs">
        <button
          className="shrink-0 p-0.5 rounded hover:bg-muted transition-colors"
          onClick={() => setBundleExpanded(!bundleExpanded)}
          title={bundleExpanded ? "Collapse" : "Expand sub-items"}
        >
          {bundleExpanded ? (
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3 w-3 text-muted-foreground" />
          )}
        </button>

        <div className="flex items-center gap-1 min-w-0 flex-1">
          <Package className="h-3 w-3 text-primary shrink-0" />
          {isBundleLength ? (
            <span className="font-medium truncate">
              {/kit/i.test(item.bundleName || "") ? "Piping kit" : item.bundleName} · {formatQty1(multiplier)}m
            </span>
          ) : item.bundleItems && item.bundleName ? (
            <BundleItemsPopover bundleName={item.bundleName} items={item.bundleItems} side="top">
              <span className="font-medium truncate max-w-[100px] cursor-pointer hover:underline">
                {item.bundleName}
              </span>
            </BundleItemsPopover>
          ) : (
            <span className="font-medium truncate max-w-[100px]">{item.bundleName}</span>
          )}
          <Badge variant="secondary" className="text-xs px-1 py-0 shrink-0">
            {item.bundleItems?.length || item.kitContents?.length || 0} items
          </Badge>
          {kitCost > 0 && (
            <Badge variant="outline" className="text-xs px-1 py-0 h-3.5 border-green-500/40 text-green-600 shrink-0">
              {kitMarkup}% M/Up · cost {formatZAR(kitCost)}
            </Badge>
          )}
          {kitWarn && <WarnChip label={kitWarn.label} short={kitWarn.short} tone={kitWarn.tone} />}
        </div>

        {/* Multiplier control */}
        <Button variant="outline" size="icon" className="h-5 w-5 shrink-0" onClick={decrement} disabled={multiplier <= sliderMin}>
          <Minus className="h-3 w-3" />
        </Button>
        <Input
          type="number" min={sliderMin} max={sliderMax} step={sliderStep} value={multiplier}
          onChange={handleInputChange}
          className="h-5 w-12 text-xs text-center px-0.5 shrink-0"
        />
        <Button variant="outline" size="icon" className="h-5 w-5 shrink-0" onClick={increment} disabled={multiplier >= sliderMax}>
          <Plus className="h-3 w-3" />
        </Button>
        <span className="text-xs text-muted-foreground shrink-0">{isBundleLength ? "m" : "×"}</span>

        <span className="font-semibold text-xs whitespace-nowrap shrink-0 ml-auto">
          R{bundleDisplayPrice.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}
        </span>
        <Button variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-destructive/60 hover:text-destructive" onClick={onRemove}>
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>

      {/* Metre run: slider + typed metres share one length value.
          Length = charged metres (10% waste is applied once, upstream, when a
          run is converted to charged metres — never again here). */}
      {isBundleLength && (
        <div className="flex items-center gap-2 px-2 pb-2" data-no-dnd="true" onPointerDown={(e) => e.stopPropagation()}>
          <Slider
            value={[multiplier]}
            min={sliderMin}
            max={sliderMax}
            step={sliderStep}
            onValueChange={([v]) => onUpdateLength(v)}
            className="flex-1"
            aria-label="Piping kit metres"
          />
          <span className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">
            R{bundleUnitPx.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}/m
          </span>
        </div>
      )}

      {/* Hydrated kits may only carry kitContents — read-only name/qty peek */}
      {bundleExpanded && !(item.bundleItems && item.bundleItems.length > 0) && (
        <div className="border-t border-border/50 bg-muted/30 px-3 py-1.5 space-y-0.5">
          {(item.kitContents || []).length === 0 && (
            <div className="text-xs text-muted-foreground pl-4">No contents recorded</div>
          )}
          {(item.kitContents || []).map((k, idx) => (
            <div key={idx} className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="truncate flex-1 min-w-0 pl-4">{k.name}</span>
              <span className="shrink-0 tabular-nums">
                {k.isLengthItem ? `${formatQty1(multiplier)}m` : `×${k.quantity * (isBundleLength ? 1 : multiplier)}`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Expanded sub-items (read-only) */}
      {bundleExpanded && item.bundleItems && item.bundleItems.length > 0 && (
        <div className="border-t border-border/50 bg-muted/30 px-3 py-1.5 space-y-0.5">
          {item.bundleItems.map((sub, idx) => {
            const subQty = sub.isLengthItem
              ? (sub.length || 1) * multiplier
              : sub.quantity * multiplier;
            const subUnit = resolvePricingUnit(sub.product);
            // Sell per unit/metre from net cost × that product's markup, once.
            const subUnitPrice = getEffectiveUnitPrices(sub.product, sub.isLengthItem).unitSell;
            const subPrice = computeLineTotal(subQty, subUnitPrice, subUnit);

            return (
              <div key={idx} className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="truncate flex-1 min-w-0 pl-4">
                  {getProductDisplayName(sub.product)}
                </span>
                <span className="shrink-0 tabular-nums">
                  {sub.isLengthItem ? `${subQty.toFixed(1)}m` : `×${subQty}`}
                </span>
                <span className="shrink-0 w-14 text-right tabular-nums">
                  R{subPrice.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** ±5 pills: per-quote markup override for one line (instanceId, %). Provided by QuoteBuilderTab. */
export const BasketMarkupContext = createContext<((instanceId: string, pct: number) => void) | null>(null);

/** Regular product item card — shared between admin and agent builders */
export function RegularItemCard({
  item,
  isCompact,
  onRemove,
  onUpdateQuantity,
  onUpdateLength,
}: SharedBasketItemProps) {
  const unit = resolvePricingUnit(item.product);
  /** Measured units (m, g, kg, l, ml, roll, custom) use the length field as the entered qty. */
  const isMeasured = !["each", "box", "pack"].includes(unit.unit_type);
  const setLineMarkup = useContext(BasketMarkupContext);
  // ±5 saves a per-quote override on this line (never the product); the price shown is the saved price.
  const markupAdj: number = 0;
  const setMarkupAdj = (f: (m: number) => number) => setLineMarkup?.(item.instanceId, Math.max(0, f(baseMarkup)));
  // True markup from real cost vs sell (kits/bundles: component costs), not the
  // product's stored markup field — that belonged to the first kit component.
  const baseMarkup = Math.round(lineMarkupPercent(item) || resolveProductMarkupPercent(item.product as any));
  const lineCost = calculateBasketItemCost(item);
  const warn = markupDrift(calculateBasketItemSell(item), lineCost, standardMarkupFor(item.product), item.quantity);
  const { find: findSpecial } = useActiveSpecials();
  const sp = findSpecial(item.product.id, item.product.product_code);
  const spChip = sp ? <SpecialChip cost={Number(sp.special_cost)} endDate={sp.end_date} pdfPath={sp.specials_pdf_path} stock={stockLabel(sp)} /> : null;
  const effectiveMarkup = baseMarkup + markupAdj;

  const { unitSell: rawUnitSell, isPackItem, packQty } = getEffectiveUnitPrices(item.product);
  // Apply markup adjustment
  const markupMultiplier = markupAdj !== 0 ? (1 + effectiveMarkup / 100) / (1 + baseMarkup / 100) : 1;
  const unitSell = rawUnitSell * markupMultiplier;

  /** Price covering unit.price_per_unit_qty of the item, markup applied. */
  // price_per_metre is COST/m — always use the marked-up sell rate.
  const unitPrice = isMeasured && item.product.price_per_metre
    ? unitSell * unit.price_per_unit_qty
    : unitSell;
  const enteredQty = isMeasured ? (item.length || 1) : item.quantity;

  const price = computeLineTotal(enteredQty, unitPrice, unit);
  const displayPrice = item.isBundle
    ? item.bundlePricingType === "p/meter"
      ? (item.bundleUnitPrice || 0) * (item.length || 1)
      : (item.bundleUnitPrice || 0) * item.quantity
    : price;


  if (isCompact) {
    return (
      <div className="flex items-center gap-1 rounded border bg-background px-1 py-0.5 text-xs">
        <div className="min-w-0 flex-1 truncate font-medium flex items-center gap-0.5">
          <span className="truncate">{getProductDisplayName(item.product)}</span>
          <Badge variant="outline" className="text-xs px-1 py-0 h-3 border-green-500/40 text-green-600 shrink-0">{effectiveMarkup}% M/Up{lineCost > 0 ? ` · cost ${formatZAR(lineCost)}` : ""}</Badge>
          {warn && <WarnChip label={warn.label} short={warn.short} tone={warn.tone} />}{spChip}
          <ProductInfoDialog product={item.product} />
        </div>
        {isMeasured ? (
          <div className="flex items-center gap-0.5 shrink-0">
            <Input {...qtyInputProps(unit)} value={formatQty(item.length || 1, unit)}
              onChange={(e) => onUpdateLength(sanitizeQty(parseFloat(e.target.value), unit))}
              className="h-4 w-10 text-xs text-center px-0.5" />
            <span className="text-xs text-muted-foreground">{unit.unit_type === "roll" ? "m" : unit.unit_type}</span>
          </div>
        ) : (

          <div className="flex items-center gap-0 shrink-0">
            <Button variant="ghost" size="icon" className="h-4 w-4" onClick={() => onUpdateQuantity(item.quantity - 1)} disabled={item.quantity <= 1}>
              <Minus className="h-2 w-2" />
            </Button>
            <span className="w-4 text-center font-semibold">{item.quantity}</span>
            <Button variant="ghost" size="icon" className="h-4 w-4" onClick={() => onUpdateQuantity(item.quantity + 1)}>
              <Plus className="h-2 w-2" />
            </Button>
          </div>
        )}
        {/* Markup quick-adjust */}
        <div className="flex items-center gap-0.5 shrink-0" data-no-dnd="true">
          <button
            className="h-3.5 px-1 rounded-full bg-muted text-xs font-medium text-muted-foreground hover:bg-destructive/20 hover:text-destructive transition-colors"
            onClick={() => setMarkupAdj(prev => prev - 5)}
            onPointerDown={(e) => e.stopPropagation()}
          >-5</button>
          <span className="text-xs font-semibold text-foreground w-6 text-center">{effectiveMarkup}%</span>
          <button
            className="h-3.5 px-1 rounded-full bg-muted text-xs font-medium text-muted-foreground hover:bg-green-500/20 hover:text-green-600 transition-colors"
            onClick={() => setMarkupAdj(prev => prev + 5)}
            onPointerDown={(e) => e.stopPropagation()}
          >+5</button>
        </div>
        <span className="font-bold w-12 text-right shrink-0">
          R{displayPrice.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}
        </span>
        <Button variant="ghost" size="icon" className="h-4 w-4 text-destructive/60 hover:text-destructive shrink-0" onClick={onRemove}>
          <Trash2 className="h-2 w-2" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-md border bg-background p-1.5 text-xs">
      <div className={`shrink-0 rounded p-1 ${getCategoryBg(item.product.product_category)}`}>
        {getCategoryIcon(item.product.product_category, "h-3 w-3")}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium truncate flex items-center gap-1">
          <span className="truncate">{getProductDisplayName(item.product)}</span>
          <Badge variant="outline" className="text-xs px-1 py-0 h-3.5 border-green-500/40 text-green-600 shrink-0">{effectiveMarkup}% M/Up{lineCost > 0 ? ` · cost ${formatZAR(lineCost)}` : ""}</Badge>
          {warn && <WarnChip label={warn.label} short={warn.short} tone={warn.tone} />}{spChip}
          <ProductInfoDialog product={item.product} />
        </p>
        <div className="flex items-center gap-1.5">
          <p className="text-xs font-mono font-medium text-primary/80 truncate">
            {item.product.product_code}
          </p>
          {isMeasured && (
            <Badge variant="outline" className="text-xs px-1 py-0 h-3.5 gap-0.5 border-orange-400/40 text-orange-600">
              <Ruler className="h-2 w-2" />
              {formatUnitPrice(unitPrice, unit)}
            </Badge>
          )}
          {!isMeasured && isPackItem && (
            <Badge variant="outline" className="text-xs px-0.5 py-0 h-3 border-muted-foreground/40 text-muted-foreground">
              pk/{packQty} · R{unitSell.toFixed(2)}/ea
            </Badge>
          )}
        </div>
      </div>
      {isMeasured ? (
        <div className="flex items-center gap-1 shrink-0">
          <Input {...qtyInputProps(unit)} value={formatQty(item.length || 1, unit)}
            onChange={(e) => onUpdateLength(sanitizeQty(parseFloat(e.target.value), unit))}
            className="h-6 w-14 text-xs text-center px-1" />
          <span className="text-xs text-muted-foreground">{unit.unit_type === "roll" ? "m" : unit.unit_type}</span>
        </div>
      ) : (

        <div className="flex items-center gap-0.5 shrink-0">
          <Button variant="outline" size="icon" className="h-5 w-5" onClick={() => onUpdateQuantity(item.quantity - 1)} disabled={item.quantity <= 1}>
            <Minus className="h-2.5 w-2.5" />
          </Button>
          <span className="w-6 text-center font-semibold text-xs">{item.quantity}</span>
          <Button variant="outline" size="icon" className="h-5 w-5" onClick={() => onUpdateQuantity(item.quantity + 1)}>
            <Plus className="h-2.5 w-2.5" />
          </Button>
        </div>
      )}
      {/* Markup quick-adjust pills */}
      <div className="flex items-center gap-0.5 shrink-0" data-no-dnd="true">
        <button
          className="h-5 px-1.5 rounded-full bg-muted text-xs font-semibold text-muted-foreground hover:bg-destructive/20 hover:text-destructive transition-colors"
          onClick={() => setMarkupAdj(prev => prev - 5)}
          onPointerDown={(e) => e.stopPropagation()}
          title="Decrease markup 5%"
        >-5%</button>
        <span className="text-xs font-bold text-foreground w-8 text-center tabular-nums">{effectiveMarkup}%</span>
        <button
          className="h-5 px-1.5 rounded-full bg-muted text-xs font-semibold text-muted-foreground hover:bg-green-500/20 hover:text-green-600 transition-colors"
          onClick={() => setMarkupAdj(prev => prev + 5)}
          onPointerDown={(e) => e.stopPropagation()}
          title="Increase markup 5%"
        >+5%</button>
      </div>
      <span className="text-xs font-bold w-16 text-right shrink-0">
        R{displayPrice.toLocaleString("en-ZA")}
      </span>
      <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive/60 hover:text-destructive shrink-0" onClick={onRemove}>
        <Trash2 className="h-2.5 w-2.5" />
      </Button>
    </div>
  );
}

/** Unified basket item renderer — delegates to bundle or regular card */
export function SharedBasketItemCard(props: SharedBasketItemProps) {
  if (props.item.isBundle) {
    return <CollapsibleBundleCard {...props} />;
  }
  return <RegularItemCard {...props} />;
}
