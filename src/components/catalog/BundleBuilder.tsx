import { useState, useEffect } from "react";
import { allTermsMatchBlob, buildSupabaseOrFilter } from "./searchSynonyms";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import { ArrowLeft, Plus, Trash2, Search, X, Ruler } from "lucide-react";
import { FileImage } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import VisualPdfBundlePicker from "./VisualPdfBundlePicker";
import StickyActionBar, { STICKY_ACTION_BAR_SPACER } from "@/components/shared/StickyActionBar";
import PricingUnitEditor from "./PricingUnitEditor";
import {
  computeLineTotal,
  formatUnitPrice,
  qtyInputProps,
  resolvePricingUnit,
  sanitizeQty,
  formatQty,
  roundMoney,
  type PricingUnit,
} from "@/lib/pricingUnits";
import { packUnits } from "./quote-builder/BundleItemsPopover";

/** Parse "0.5", "1/3", "1 1/2" → number (up to 10 dp). */
export function parseKitQty(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const m = t.match(/^(?:(\d+(?:\.\d+)?)\s+)?(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  let v: number;
  if (m) {
    const den = Number(m[3]);
    if (!(den > 0)) return null;
    v = (m[1] ? Number(m[1]) : 0) + Number(m[2]) / den;
  } else {
    v = Number(t);
  }
  if (!Number.isFinite(v) || v < 0) return null;
  return Math.round(v * 1e10) / 1e10;
}


const BUNDLE_TYPES = [
  { value: "piping_kit", label: "Piping Kit", desc: "Copper + Lagging" },
  { value: "electrical_kit", label: "Electrical Kit", desc: "Cable + Drain" },
  { value: "full_install_kit", label: "Full Install Kit", desc: "All materials" },
];

type BundleItemLocal = {
  id?: string;
  supplier_product_id: string;
  quantity: number;
  length_metres: number | null;
  is_length_item: boolean;
  is_optional: boolean;
  notes: string;
  sort_order: number;
  description: string;
  product_code: string;
  cost_price: number;
  price_per_metre: number | null;
  sold_in_length: boolean;
  supplier_name?: string;
  pipe_size?: string;
  short_name?: string;
  /** Unit-based pricing */
  unit: PricingUnit;
  /** Price that covers unit.price_per_unit_qty of the item */
  unit_price: number;
  /** Quantity the user entered, expressed in unit.unit_type */
  entered_qty: number;
  /** Pieces the catalog price covers (bag of 100 → 100); unit_price is then per piece. */
  pack_units?: number;
  pack_price?: number;
  /** Raw text while typing a quantity (fractions allowed). */
  qty_text?: string;
};


type Props = {
  bundleId: string | null;
  onClose: () => void;
};

const BundleBuilder = ({ bundleId, onClose }: Props) => {
  const isEditing = !!bundleId;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [bundleType, setBundleType] = useState("full_install_kit");
  const [items, setItems] = useState<BundleItemLocal[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [visualPickerOpen, setVisualPickerOpen] = useState(false);
  const [unitEditorIdx, setUnitEditorIdx] = useState<number | null>(null);


  // Load existing bundle
  const { data: existingBundle } = useQuery({
    queryKey: ["bundle-detail", bundleId],
    enabled: isEditing,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("installation_bundles")
        .select("*")
        .eq("id", bundleId!)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const { data: existingItems } = useQuery({
    queryKey: ["bundle-items-edit", bundleId],
    enabled: isEditing,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bundle_items")
        .select("*, supplier_products(description, product_code, cost_price, price_per_metre, sold_in_length, pipe_size, short_name, pack_qty, unit_type, price_per_unit_qty, price_per_unit_label, allows_decimal_qty, qty_step, min_qty, suppliers(name))")
        .eq("bundle_id", bundleId!)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (existingBundle) {
      setName(existingBundle.name);
      setDescription(existingBundle.description || "");
      setBundleType((existingBundle as any).bundle_type || "full_install_kit");
    }
  }, [existingBundle]);

  useEffect(() => {
    if (existingItems) {
      setItems(existingItems.map((item: any) => {
        const product = item.supplier_products || {};
        // Prefer unit fields stored on the bundle item, else fall back to the product
        const unit = resolvePricingUnit(
          item.unit_type ? item : { ...product, sold_in_length: item.is_length_item || product.sold_in_length }
        );
        const isLen = unit.unit_type === "m" || unit.unit_type === "roll";
        const pk = isLen ? 1 : packUnits(product);
        const unitPrice = isLen && product.price_per_metre
          ? product.price_per_metre * unit.price_per_unit_qty
          : (product.cost_price || 0) / pk;
        return {
          id: item.id,
          supplier_product_id: item.supplier_product_id,
          quantity: item.quantity,
          length_metres: item.length_metres,
          is_length_item: item.is_length_item,
          is_optional: item.is_optional ?? false,
          notes: item.notes || "",
          sort_order: item.sort_order,
          description: product.description || "",
          product_code: product.product_code || "",
          cost_price: product.cost_price || 0,
          price_per_metre: product.price_per_metre,
          sold_in_length: product.sold_in_length || false,
          supplier_name: product.suppliers?.name,
          pipe_size: product.pipe_size,
          short_name: product.short_name,
          unit,
          unit_price: unitPrice,
          // Stored value untouched (e.g. 0.3333333333 m tape per kit metre).
          entered_qty: Number(isLen ? (item.length_metres ?? item.quantity ?? 1) : (item.quantity ?? 1)),
          pack_units: pk,
          pack_price: product.cost_price || 0,
        } satisfies BundleItemLocal;
      }));

    }
  }, [existingItems]);

  // Product search — multi-term search across all fields (same logic as ProductPalette)
  const { data: searchResults = [] } = useQuery({
    queryKey: ["bundle-product-search", search],
    enabled: search.length >= 2,
    queryFn: async () => {
      // Split into individual terms for multi-term matching
      const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (terms.length === 0) return [];

      // Build broad OR filter using ALL terms + their synonyms
      const searchFields = ["description", "product_code", "short_name", "brand", "category"];
      const orFilter = buildSupabaseOrFilter(terms, searchFields);

      const { data, error } = await supabase
        .from("supplier_products")
        .select("id, description, product_code, cost_price, price_per_metre, sold_in_length, pipe_size, short_name, brand, category, pack_qty, unit_type, price_per_unit_qty, price_per_unit_label, allows_decimal_qty, qty_step, min_qty, suppliers(name)")
        .or("archived.is.null,archived.eq.false")
        .or(orFilter)
        .limit(300);
      if (error) {
        console.error("[BundleSearch] query error:", error);
        throw error;
      }

      // Client-side: require ALL terms match in the combined blob
      const filtered = (data || []).filter(p => {
        const blob = [p.product_code, p.short_name, p.description, p.brand, p.category, p.suppliers?.name]
          .filter(Boolean).join(" ").toLowerCase();
        return allTermsMatchBlob(terms, blob);
      });

      console.log(`[BundleSearch] "${search}" → DB: ${data?.length}, after multi-term filter: ${filtered.length}`);
      return filtered as any[];
    },
  });

  const addItem = (product: any) => {
    if (items.some(i => i.supplier_product_id === product.id)) {
      toast.info("Item already in bundle");
      return;
    }
    const unit = resolvePricingUnit(product);
    const isLen = unit.unit_type === "m" || unit.unit_type === "roll";
    const pk = isLen ? 1 : packUnits(product);
    const unitPrice = isLen && product.price_per_metre
      ? product.price_per_metre * unit.price_per_unit_qty
      : (product.cost_price || 0) / pk;
    const startQty = sanitizeQty(isLen ? 4 : Math.max(unit.min_qty, unit.qty_step), unit);
    setItems(prev => [...prev, {
      supplier_product_id: product.id,
      quantity: isLen ? 1 : startQty,
      length_metres: isLen ? startQty : null,
      is_length_item: isLen,
      is_optional: false,
      notes: "",
      sort_order: prev.length,
      description: product.description,
      product_code: product.product_code,
      cost_price: product.cost_price,
      price_per_metre: product.price_per_metre,
      sold_in_length: product.sold_in_length || false,
      supplier_name: product.suppliers?.name,
      pipe_size: product.pipe_size,
      short_name: product.short_name,
      unit,
      unit_price: unitPrice,
      entered_qty: startQty,
      pack_units: pk,
      pack_price: product.cost_price || 0,
    }]);
    setPickerOpen(false);
    setSearch("");
  };

  const removeItem = (index: number) => {
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: string, value: any) => {
    setItems(prev => prev.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const setItemUnit = (index: number, unit: PricingUnit) => {
    setItems(prev => prev.map((item, i) =>
      i === index
        ? { ...item, unit, entered_qty: sanitizeQty(item.entered_qty, unit), is_length_item: unit.unit_type === "m" || unit.unit_type === "roll" }
        : item
    ));
  };

  /** One formula for every item: (enteredQty / price_per_unit_qty) * unitPrice */
  const getLineTotal = (item: BundleItemLocal) =>
    (item.pack_units ?? 1) > 1
      ? roundMoney(item.entered_qty * item.unit_price) // unit_price is per piece
      : computeLineTotal(item.entered_qty, item.unit_price, item.unit);

  /** Kit priced per kit metre: quantities are per 1 m of kit. */
  const perMetreKit = items.some((i) => i.is_length_item && !i.is_optional);


  const bundleTotal = items.reduce((sum, item) => sum + getLineTotal(item), 0);

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("Bundle name is required");
      return;
    }
    setSaving(true);
    try {
      let bid: string;
      const bundleData: any = {
        name: name.trim(),
        description: description.trim() || null,
        bundle_type: bundleType,
        ac_type: null,
        btu_rating: null,
        pipe_size: null,
      };

      if (isEditing) {
        const { error } = await supabase.from("installation_bundles").update(bundleData).eq("id", bundleId!);
        if (error) throw error;
        bid = bundleId!;
        await supabase.from("bundle_items").delete().eq("bundle_id", bid);
      } else {
        const { data, error } = await supabase.from("installation_bundles").insert(bundleData).select().single();
        if (error) throw error;
        bid = data.id;
      }

      if (items.length > 0) {
        const itemRows = items.map((item, i) => ({
          bundle_id: bid,
          supplier_product_id: item.supplier_product_id,
          quantity: item.entered_qty,
          length_metres: item.is_length_item ? item.entered_qty : null,
          is_length_item: item.is_length_item,
          is_optional: item.is_optional,
          notes: item.notes || null,
          sort_order: i,
          unit_type: item.unit.unit_type,
          price_per_unit_qty: item.unit.price_per_unit_qty,
          price_per_unit_label: item.unit.price_per_unit_label,
          allows_decimal_qty: item.unit.allows_decimal_qty,
          qty_step: item.unit.qty_step,
          min_qty: item.unit.min_qty,
        }));

        const { error: iErr } = await supabase.from("bundle_items").insert(itemRows);
        if (iErr) throw iErr;
      }

      toast.success(isEditing ? "Bundle updated" : "Bundle created");
      onClose();
    } catch (e: any) {
      toast.error(e.message || "Failed to save bundle");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`space-y-4 ${STICKY_ACTION_BAR_SPACER}`}>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h3 className="font-semibold">{isEditing ? "Edit Bundle" : "Create Bundle"}</h3>
      </div>

      {/* Bundle metadata */}
      <Card className="p-4 space-y-3">
        <div>
          <Label className="text-xs">Bundle Name *</Label>
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. 12K Midwall Piping Kit" />
        </div>
        <div>
          <Label className="text-xs">Description</Label>
          <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Optional description" />
        </div>
        <div>
          <Label className="text-xs">Bundle Type</Label>
          <Select value={bundleType} onValueChange={setBundleType}>
            <SelectTrigger><SelectValue placeholder="Select type..." /></SelectTrigger>
            <SelectContent>
              {BUNDLE_TYPES.map(t => (
                <SelectItem key={t.value} value={t.value}>
                  <span>{t.label}</span>
                  <span className="text-muted-foreground ml-1.5 text-xs">— {t.desc}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Items */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <Label className="text-sm font-medium">Bundle Items ({items.length})</Label>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setVisualPickerOpen(true)}>
              <FileImage className="h-3.5 w-3.5" /> Visual PDF
            </Button>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setPickerOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Item
            </Button>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No items yet. Click "Add Item" to search and add products.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th className="text-left font-medium py-1.5 w-20">Code</th>
                  <th className="text-left font-medium py-1.5">Description</th>
                  <th className="text-right font-medium py-1.5 w-28">{perMetreKit ? "Qty per kit metre" : "Qty"}</th>
                  <th className="text-right font-medium py-1.5 w-28">Unit Price</th>
                  <th className="text-right font-medium py-1.5 w-20">Line Total</th>
                  <th className="text-center font-medium py-1.5 w-16">Optional</th>
                  <th className="w-8"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const lineTotal = getLineTotal(item);
                  return (
                    <tr key={idx} className="border-b border-dashed">
                      <td className="py-1.5">
                        <span className="font-mono text-xs text-muted-foreground">{item.product_code}</span>
                      </td>
                      <td className="py-1.5">
                        <div className="font-medium truncate max-w-[220px] text-xs">{item.description?.slice(0, 50)}</div>
                        <div className="flex items-center gap-1.5">
                          {item.pipe_size && (
                            <span className="text-xs text-muted-foreground">⌀ {item.pipe_size}</span>
                          )}
                          <button
                            type="button"
                            className="text-xs text-primary hover:underline"
                            onClick={() => setUnitEditorIdx(idx)}
                          >
                            {(item.pack_units ?? 1) > 1
                              ? `R${item.unit_price.toFixed(2)} each (bag of ${item.pack_units} @ R${(item.pack_price ?? 0).toFixed(2)})`
                              : formatUnitPrice(item.unit_price, item.unit)} · change unit
                          </button>
                        </div>
                      </td>
                      <td className="text-right py-1.5">
                        <div className="flex items-center justify-end gap-1">
                          {perMetreKit ? (
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={item.qty_text ?? String(+item.entered_qty.toFixed(4))}
                              title={String(item.entered_qty)}
                              onChange={e => {
                                const text = e.target.value;
                                const v = parseKitQty(text);
                                setItems(prev => prev.map((it, i) => i === idx ? { ...it, qty_text: text, ...(v != null ? { entered_qty: v } : {}) } : it));
                              }}
                              onBlur={() => updateItem(idx, "qty_text", undefined)}
                              className="h-6 w-16 text-xs text-right px-1"
                            />
                          ) : (
                            <Input
                              {...qtyInputProps(item.unit)}
                              value={item.entered_qty}
                              onChange={e => {
                                const raw = parseFloat(e.target.value);
                                updateItem(idx, "entered_qty", sanitizeQty(Number.isFinite(raw) ? raw : item.unit.min_qty, item.unit));
                              }}
                              className="h-6 w-16 text-xs text-right px-1"
                            />
                          )}
                          <span className="text-muted-foreground text-xs">
                            {perMetreKit
                              ? (item.is_length_item ? "m / kit m" : "ea / kit m")
                              : (item.unit.unit_type === "each" ? "ea" : item.unit.unit_type)}
                          </span>
                        </div>
                      </td>
                      <td className="text-right py-1.5">
                        <div className="flex items-center justify-end gap-1">
                          <Input
                            type="number"
                            step="any"
                            min={0}
                            value={item.unit_price}
                            onChange={e => updateItem(idx, "unit_price", parseFloat(e.target.value) || 0)}
                            className="h-6 w-20 text-xs text-right px-1"
                          />
                          <span className="text-muted-foreground text-xs">/{(item.pack_units ?? 1) > 1 ? "ea" : item.unit.price_per_unit_label}</span>
                        </div>
                      </td>

                      <td className="text-right py-1.5 font-medium">R{lineTotal.toFixed(2)}</td>
                      <td className="text-center py-1.5">
                        <Checkbox
                          checked={item.is_optional}
                          onCheckedChange={(checked) => updateItem(idx, "is_optional", !!checked)}
                        />
                      </td>
                      <td className="py-1.5">
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => removeItem(idx)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2">
                  <td colSpan={4} className="py-2 text-right font-semibold text-sm">{perMetreKit ? "Total per kit metre:" : "Bundle Total:"}</td>
                  <td className="py-2 text-right font-bold text-sm text-primary">R{bundleTotal.toFixed(2)}</td>
                  <td colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {/* Actions — sticky above the fixed app footer/bottom nav */}
      <StickyActionBar>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : isEditing ? "Update Bundle" : "Save Bundle"}
        </Button>
      </StickyActionBar>


      {/* Pricing Unit Dialog */}
      <Dialog open={unitEditorIdx !== null} onOpenChange={(o) => !o && setUnitEditorIdx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pricing Unit</DialogTitle>
          </DialogHeader>
          {unitEditorIdx !== null && items[unitEditorIdx] && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">{items[unitEditorIdx].description}</p>
              <PricingUnitEditor
                value={items[unitEditorIdx].unit}
                unitPrice={items[unitEditorIdx].unit_price}
                onChange={(u) => setItemUnit(unitEditorIdx, u)}
              />
              <p className="text-xs text-muted-foreground">
                {formatQty(items[unitEditorIdx].entered_qty, items[unitEditorIdx].unit)}{" "}
                {items[unitEditorIdx].unit.unit_type} at {formatUnitPrice(items[unitEditorIdx].unit_price, items[unitEditorIdx].unit)} ={" "}
                <span className="font-semibold text-foreground">R{getLineTotal(items[unitEditorIdx]).toFixed(2)}</span>
              </p>
              <div className="flex justify-end">
                <Button size="sm" onClick={() => setUnitEditorIdx(null)}>Done</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>


      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Product to Bundle</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by code, name or description..."
              className="pl-9"
              autoFocus
            />
            {search && (
              <Button variant="ghost" size="icon" className="absolute right-1 top-1 h-7 w-7" onClick={() => setSearch("")}>
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <div className="max-h-[350px] overflow-y-auto space-y-1">
            {search.length < 2 ? (
              <p className="text-sm text-muted-foreground text-center py-4">Type at least 2 characters to search...</p>
            ) : searchResults.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No products found</p>
            ) : (
              searchResults.map(p => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-2 rounded hover:bg-muted cursor-pointer text-sm"
                  onClick={() => addItem(p)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground shrink-0">{p.product_code}</span>
                      <span className="font-medium truncate text-xs">{p.short_name || p.description?.slice(0, 40)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground flex gap-2 flex-wrap mt-0.5">
                      {p.pipe_size && <span>⌀ {p.pipe_size}</span>}
                      {p.suppliers?.name && <span>• {p.suppliers.name}</span>}
                      {p.sold_in_length && p.price_per_metre && (
                        <Badge variant="outline" className="text-xs h-4 border-green-500/50 text-green-700 bg-green-500/10 px-1">
                          <Ruler className="inline-block h-3.5 w-3.5 mr-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" />R{p.price_per_metre.toFixed(2)}/m
                        </Badge>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-medium ml-2 shrink-0">R{p.cost_price?.toFixed(2) || "0.00"}</span>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Visual PDF Picker */}
      <VisualPdfBundlePicker
        open={visualPickerOpen}
        onOpenChange={setVisualPickerOpen}
        onAddProduct={addItem}
        existingProductIds={new Set(items.map(i => i.supplier_product_id))}
      />
    </div>
  );
};

export default BundleBuilder;
