import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { liveProducts } from "@/lib/liveProducts";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { fetchInstallTemplates, ROLE_LABEL, type InstallTemplate } from "@/lib/installTemplates";
import {
  btuRangeLabel, codeKey, lineName, linesChanged, planSave, productName, roleForProduct, sizeLabel,
  toEditLines, unitLabel, validateLines, type EditLine, type EditorBundle, type EditorProduct,
} from "@/lib/installTemplateEditor";
import { useCanWriteMasterCatalog } from "@/components/catalog/MasterCatalogGate";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ArrowLeft, ChevronRight, Loader2, Minus, Plus, Search, Trash2, Wrench } from "lucide-react";

/**
 * Install templates editor (preview, 29 Dec 2026).
 * Lists the standard install templates by unit size. Tapping one shows its
 * material lines with quantities; admins of the main company can change
 * quantities, add or remove materials and save. Templates are only read when
 * a unit is ADDED to a quote, and the lines are copied onto that quote, so a
 * saved change only affects quotes built afterwards.
 */

const CARD = "rounded-2xl border border-border bg-card shadow-sm";
const YELLOW_BTN = "bg-[#F5C400] text-[#0B1B2B] hover:bg-[#e0b400] font-semibold";

async function fetchEditorProducts(): Promise<EditorProduct[]> {
  const { data, error } = await fetchAllPages<any>((from, to) => liveProducts()
    .select("id, product_code, short_name, name, description, product_category, sold_in_length, unit_length")
    .or("archived.is.null,archived.eq.false")
    .eq("is_active", true)
    .order("id", { ascending: true })
    .range(from, to));
  if (error) throw error;
  return (data || []) as EditorProduct[];
}

async function fetchKits(): Promise<EditorBundle[]> {
  const { data, error } = await (supabase.from("installation_bundles") as any)
    .select("id, name, bundle_type, is_active, min_btu, max_btu")
    .eq("is_active", true)
    .order("name");
  if (error) throw error;
  return ((data || []) as EditorBundle[]).filter((b) => !b.bundle_type || b.bundle_type === "piping_kit");
}

function fmtQty(n: number) { return String(Math.round((Number(n) || 0) * 100) / 100); }

export default function AdminInstallTemplatesPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { canWrite, isLoading: accessLoading } = useCanWriteMasterCatalog();

  const templatesQ = useQuery({ queryKey: ["install-templates"], queryFn: fetchInstallTemplates });
  const productsQ = useQuery({ queryKey: ["install-template-editor-products"], queryFn: fetchEditorProducts, staleTime: 5 * 60_000 });
  const kitsQ = useQuery({ queryKey: ["install-template-editor-kits"], queryFn: fetchKits, staleTime: 5 * 60_000 });

  const templates = templatesQ.data || [];
  const products = productsQ.data || [];
  const kits = kitsQ.data || [];
  const loading = templatesQ.isLoading || productsQ.isLoading || kitsQ.isLoading;
  const loadError = templatesQ.error || productsQ.error || kitsQ.error;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = templates.find((t) => t.id === selectedId) || null;

  return (
    <div className="mx-auto w-full max-w-6xl px-3 pb-10 pt-3 md:px-6" data-testid="install-templates-page">
      <header className="mb-3 flex items-start gap-3">
        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F2A3F] text-[#F5C400]">
          <Wrench className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground md:text-2xl">Install templates</h1>
          <p className="text-sm text-muted-foreground">
            The standard installation materials Field Lynk adds to a quote for each unit size.
          </p>
        </div>
      </header>

      {!accessLoading && !canWrite && (
        <p className="mb-3 rounded-xl border border-border bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="install-templates-readonly">
          View only. Only an admin of the main company can change install templates.
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : loadError ? (
        <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">Couldn't load the install templates. {(loadError as Error).message}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[340px_minmax(0,1fr)]">
          <section className={cn(selected && "hidden md:block")} aria-label="Unit sizes">
            <SizeList templates={templates} products={products} selectedId={selectedId} onSelect={setSelectedId} />
          </section>
          <section className={cn(!selected && "hidden md:block")}>
            {selected ? (
              <TemplateEditor
                key={selected.id + ":" + selected.items.map((i) => i.id + i.default_qty + i.default_length_m + i.included + i.bundle_id + i.product_code).join("|")}
                template={selected}
                products={products}
                kits={kits}
                canEdit={canWrite}
                onBack={() => setSelectedId(null)}
                onSaved={async () => {
                  await qc.invalidateQueries({ queryKey: ["install-templates"] });
                }}
                toast={toast}
              />
            ) : (
              <div className={cn(CARD, "flex h-full min-h-[200px] items-center justify-center p-6 text-center text-sm text-muted-foreground")}>
                Pick a unit size to see its standard materials.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function SizeList({ templates, products, selectedId, onSelect }: { templates: InstallTemplate[]; products: EditorProduct[]; selectedId: string | null; onSelect: (id: string) => void }) {
  if (!templates.length) return <p className={cn(CARD, "p-4 text-sm text-muted-foreground")}>No install templates yet.</p>;
  return (
    <ul className="space-y-2" data-testid="install-template-sizes">
      {[...templates].sort((a, b) => a.sort_order - b.sort_order).map((t) => {
        const lines = toEditLines(t, products).filter((l) => l.included);
        const on = t.id === selectedId;
        return (
          <li key={t.id}>
            <button type="button" onClick={() => onSelect(t.id)} data-testid={`install-template-size-${sizeLabel(t)}`}
              className={cn(CARD, "flex w-full items-center gap-3 p-3 text-left transition-colors hover:border-[#F5C400]/70",
                on && "border-[#F5C400] ring-2 ring-[#F5C400]/40")}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F2A3F] text-sm font-bold text-[#F5C400]">{sizeLabel(t)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-foreground">{t.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {btuRangeLabel(t)} · {lines.length} material{lines.length === 1 ? "" : "s"}{t.is_active === false ? " · switched off" : ""}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function TemplateEditor({ template, products, kits, canEdit, onBack, onSaved, toast }: {
  template: InstallTemplate; products: EditorProduct[]; kits: EditorBundle[]; canEdit: boolean;
  onBack: () => void; onSaved: () => Promise<void>; toast: ReturnType<typeof useToast>["toast"];
}) {
  const original = useMemo(() => toEditLines(template, products), [template, products]);
  const [lines, setLines] = useState<EditLine[]>(original);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => { setLines(original); }, [original]);

  const dirty = linesChanged(original, lines);
  const error = validateLines(lines);
  const hasKit = lines.some((l) => l.role === "piping_kit");

  const setQty = (key: string, qty: number) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  const setIncluded = (key: string, included: boolean) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, included } : l)));
  const setKit = (key: string, bundle_id: string) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, bundle_id } : l)));

  const addProduct = (p: EditorProduct) => {
    setLines((ls) => [...ls, {
      id: null, key: "new-" + Math.random().toString(36).slice(2), role: roleForProduct(p.product_code), bundle_id: null,
      product_code: p.product_code, qty: 1, included: true,
    }]);
    setPickerOpen(false);
  };
  const addKit = () => {
    const match = kits.find((k) => (k.min_btu ?? 0) <= template.max_btu && (k.max_btu ?? 1e9) >= template.min_btu) || kits[0];
    setLines((ls) => [{ id: null, key: "new-kit-" + Math.random().toString(36).slice(2), role: "piping_kit", bundle_id: match?.id ?? null, product_code: null, qty: 3, included: true }, ...ls]);
  };

  const save = async () => {
    if (!canEdit || error) return;
    setSaving(true);
    try {
      const plan = planSave(original, lines, products);
      // Inserts and updates first, deletes last, so a failed save never leaves the template emptier than before.
      if (plan.inserts.length) {
        const { error: e } = await (supabase.from("install_template_items" as any) as any)
          .insert(plan.inserts.map((r) => ({ ...r, template_id: template.id })));
        if (e) throw e;
      }
      for (const u of plan.updates) {
        const { data, error: e } = await (supabase.from("install_template_items" as any) as any)
          .update(u.row).eq("id", u.id).select("id");
        if (e) throw e;
        if (!data?.length) throw new Error("The change was not saved. Only an admin of the main company can change install templates.");
      }
      if (plan.deletes.length) {
        const { data, error: e } = await (supabase.from("install_template_items" as any) as any)
          .delete().in("id", plan.deletes).select("id");
        if (e) throw e;
        if ((data?.length || 0) < plan.deletes.length) throw new Error("A removed line could not be deleted.");
      }
      await onSaved();
      toast({ title: "Saved", description: `${template.name}: new quotes will use these materials. Existing quotes stay as they are.` });
    } catch (e: any) {
      toast({ title: "Not saved", description: e?.message || "The save was rejected.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={cn(CARD, "overflow-hidden")} data-testid="install-template-editor">
      <div className="flex items-center gap-2 border-b border-border bg-[#0F2A3F] px-3 py-3 text-white">
        <button type="button" onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/10 md:hidden" aria-label="Back to unit sizes">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold">{template.name}</h2>
          <p className="text-xs text-white/70">{btuRangeLabel(template)}</p>
        </div>
        <span className="rounded-full bg-[#F5C400] px-2.5 py-0.5 text-xs font-bold text-[#0B1B2B]">{sizeLabel(template)}</span>
      </div>

      <ul className="divide-y divide-border" data-testid="install-template-lines">
        {lines.map((l) => {
          const unit = unitLabel(l, products);
          const step = unit === "m" ? 0.5 : 1;
          return (
            <li key={l.key} className={cn("px-3 py-3", !l.included && "opacity-60")} data-testid={`install-line-${l.role === "piping_kit" ? "kit" : codeKey(l.product_code)}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-snug text-foreground">{lineName(l, products, kits)}</p>
                  <p className="text-xs text-muted-foreground">
                    {l.role === "piping_kit" ? "Copper, insulation, cable and ties" : l.product_code}
                    {" · "}{ROLE_LABEL[l.role] || l.role}
                    {!l.included && " · not added to quotes"}
                  </p>
                  {l.role === "piping_kit" && canEdit && (
                    <Select value={l.bundle_id ?? ""} onValueChange={(v) => setKit(l.key, v)}>
                      <SelectTrigger className="mt-2 h-9 w-full text-xs" data-testid="install-kit-select"><SelectValue placeholder="Pick a piping kit" /></SelectTrigger>
                      <SelectContent>
                        {kits.map((k) => <SelectItem key={k.id} value={k.id} className="text-xs">{k.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                {canEdit && (
                  <button type="button" onClick={() => remove(l.key)} aria-label="Remove line"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive" data-testid="install-line-remove">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {canEdit && (
                    <button type="button" aria-label="Less" onClick={() => setQty(l.key, Math.max(step, Math.round(((Number(l.qty) || 0) - step) * 100) / 100))}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/40 hover:bg-muted"><Minus className="h-4 w-4" /></button>
                  )}
                  <Input type="number" inputMode="decimal" min={0} step={step} value={fmtQty(l.qty)} disabled={!canEdit}
                    onChange={(e) => setQty(l.key, Number(e.target.value))}
                    className="h-10 w-20 text-center text-base font-semibold" aria-label="Quantity" data-testid="install-line-qty" />
                  {canEdit && (
                    <button type="button" aria-label="More" onClick={() => setQty(l.key, Math.round(((Number(l.qty) || 0) + step) * 100) / 100)}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/40 hover:bg-muted"><Plus className="h-4 w-4" /></button>
                  )}
                  <span className="ml-1 text-sm text-muted-foreground">{unit}</span>
                </div>
                {canEdit && !l.included && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Add to quotes <Switch checked={l.included} onCheckedChange={(v) => setIncluded(l.key, v)} />
                  </label>
                )}
              </div>
            </li>
          );
        })}
        {!lines.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No materials in this template.</li>}
      </ul>

      {canEdit && (
        <div className="flex flex-wrap gap-2 border-t border-border px-3 py-3">
          <Button type="button" variant="outline" className="h-10 gap-1" onClick={() => setPickerOpen(true)} data-testid="install-add-material">
            <Plus className="h-4 w-4" /> Add material
          </Button>
          {!hasKit && (
            <Button type="button" variant="outline" className="h-10 gap-1" onClick={addKit} data-testid="install-add-kit">
              <Plus className="h-4 w-4" /> Add piping kit
            </Button>
          )}
        </div>
      )}

      {canEdit && (
        <div className="sticky bottom-0 flex flex-col gap-2 border-t border-border bg-card/95 px-3 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {error && dirty ? <span className="text-destructive">{error}</span> : dirty ? "Unsaved changes. Only quotes made after saving will use them." : "Saved. Changes only affect new quotes."}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" disabled={!dirty || saving} onClick={() => setLines(original)} data-testid="install-cancel">Undo changes</Button>
            <Button type="button" className={cn("h-11 flex-1 sm:flex-none", YELLOW_BTN)} disabled={!dirty || !!error || saving} onClick={save} data-testid="install-save">
              {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save
            </Button>
          </div>
        </div>
      )}

      <MaterialPicker open={pickerOpen} onOpenChange={setPickerOpen} products={products} existing={lines} onPick={addProduct} />
    </div>
  );
}

function MaterialPicker({ open, onOpenChange, products, existing, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; products: EditorProduct[]; existing: EditLine[]; onPick: (p: EditorProduct) => void;
}) {
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const used = new Set(existing.map((l) => codeKey(l.product_code)).filter(Boolean));
  const term = q.trim().toLowerCase();
  const list = products
    .filter((p) => p.product_code && p.product_category !== "Air Conditioning")
    .filter((p) => !term || [p.product_code, p.short_name, p.name, p.description].some((v) => String(v || "").toLowerCase().includes(term)))
    .sort((a, b) => {
      const am = a.product_category === "Consumables" ? 0 : 1, bm = b.product_category === "Consumables" ? 0 : 1;
      return am - bm || String(a.product_code).localeCompare(String(b.product_code));
    })
    .slice(0, 60);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-hidden rounded-2xl p-0" data-testid="install-material-picker">
        <DialogHeader className="border-b border-border bg-[#0F2A3F] px-4 py-3 text-left text-white">
          <DialogTitle className="text-white">Add material</DialogTitle>
          <DialogDescription className="text-white/70">Pick an item from the current price lists.</DialogDescription>
        </DialogHeader>
        <div className="px-3 pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or name" className="h-11 pl-9" data-testid="install-material-search" />
          </div>
        </div>
        <ul className="max-h-[55vh] overflow-y-auto px-3 pb-3 pt-2">
          {list.map((p) => {
            const already = used.has(codeKey(p.product_code));
            return (
              <li key={p.id}>
                <button type="button" disabled={already} onClick={() => onPick(p)} data-testid={`install-pick-${codeKey(p.product_code)}`}
                  className="flex w-full items-center gap-2 rounded-xl px-2 py-2.5 text-left hover:bg-muted disabled:opacity-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{productName(p)}</span>
                    <span className="block text-xs text-muted-foreground">{p.product_code}{already ? " · already on this template" : ""}</span>
                  </span>
                  {!already && <Plus className="h-4 w-4 shrink-0 text-[#136386]" />}
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No matching items.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
