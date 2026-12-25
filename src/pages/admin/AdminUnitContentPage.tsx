import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/sonner";
import { Check, RefreshCw, Upload, Undo2, Wand2, Loader2, ImageDown, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { QuoteUnitCardsView, ensureUnitContent } from "@/components/quoting/QuoteUnitCards";
import { normalizeModelCode, type ProductMedia } from "@/lib/unitCards";
import { isLinkedPhoto, isPhotoLookupDue, photoSourceLabel, summariseFindPhotos, type FindUnitPhotoResult } from "@/lib/unitPhotoSource";
import {
  countUnitContent,
  filterUnitContent,
  hasReviewPhoto,
  unitContentEmptyMessage,
  unitContentTabForRow,
  type UnitContentFilter,
} from "@/lib/unitContentReview";

/** Admin > Unit content (Massair admins): review, edit and approve quote unit cards. Drafts never reach clients. */

const SPEC_FIELDS: [string, string][] = [
  ["cool_kw", "Cool kW"], ["heat_kw", "Heat kW"], ["btu", "BTU/h"], ["eer", "EER"], ["cop", "COP"], ["seer", "SEER"],
  ["energy_class", "Energy class"], ["noise_in_db", "Indoor dBA (hi/lo)"], ["noise_out_db", "Outdoor dBA"],
  ["refrigerant", "Refrigerant"], ["room_m2", "Room m²"], ["warranty", "Warranty"],
  // Net (unpacked) sizes and weights only, never box/gross (Johan 13 Oct 11:45).
  ["indoor_dim_mm", "Indoor net W×H×D mm"], ["outdoor_dim_mm", "Outdoor net W×H×D mm"], ["indoor_net_kg", "Indoor net kg"], ["outdoor_net_kg", "Outdoor net kg"],
];
const ICONS = ["windfree", "ai", "fast", "protect", "inverter", "filter", "wifi", "quiet"];

type ReviewRow = ProductMedia & {
  image_source_url?: string | null; needs_review?: boolean | null;
  /** Internal only (this screen and the re-search rule); never rendered on quotes, invoices, client views or PDFs. */
  photo_confidence?: string | null; photo_origin?: string | null; photo_source_kind?: string | null; last_checked_at?: string | null;
};
type FindResponse = { error?: string; results?: (FindUnitPhotoResult & { image_url?: string })[] };

const TABS: { id: UnitContentFilter; label: string }[] = [
  { id: "todo", label: "To approve" },
  { id: "needs_photo", label: "Needs a photo" },
  { id: "approved", label: "Approved" },
  { id: "all", label: "All" },
];

const isAlphaPng = async (f: File) => {
  const b = new Uint8Array(await f.slice(0, 26).arrayBuffer());
  return b[0] === 0x89 && b[1] === 0x50 && (b[25] === 6 || b[25] === 4);
};

export default function AdminUnitContentPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<UnitContentFilter>("todo");
  const [sel, setSel] = useState<ProductMedia | null>(null);
  const [params] = useSearchParams();
  const wantModel = params.get("model");
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  const [finding, setFinding] = useState<{ done: number; total: number } | null>(null);
  const [rehosting, setRehosting] = useState(false);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["product_media_admin"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("product_media" as never) as any).select("*").order("updated_at", { ascending: false });
      if (error) throw error;
      return (data || []) as (ProductMedia & { notes?: string; fetch_error?: string; image_source_url?: string })[];
    },
  });
  // Deep link from a quote's "awaiting approval" note: open that model straight away.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !wantModel || !rows.length) return;
    const hit = rows.find((r) => r.model_key === wantModel);
    if (hit) { opened.current = true; setSel(hit); setFilter(unitContentTabForRow(hit)); }
  }, [rows, wantModel]);
  // Seed images ship with the app (/product-media/seed/*.png); move them into our own storage bucket on first admin visit.
  const moving = useRef(false);
  useEffect(() => {
    const seeds = rows.filter((r) => (r.image_url || "").startsWith("/product-media/"));
    if (!seeds.length || moving.current) return;
    moving.current = true;
    (async () => {
      for (const r of seeds) {
        try {
          const blob = await (await fetch(r.image_url!)).blob();
          const path = `cutouts/${r.model_key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
          const up = await supabase.storage.from("product-media").upload(path, blob, { contentType: "image/png", upsert: true });
          if (up.error) continue;
          const url = supabase.storage.from("product-media").getPublicUrl(path).data.publicUrl;
          await (supabase.from("product_media" as never) as any).update({ image_url: url, image_path: path }).eq("model_key", r.model_key);
        } catch { /* retry next visit */ }
      }
      qc.invalidateQueries({ queryKey: ["product_media_admin"] });
    })();
  }, [rows, qc]);

  const counts = useMemo(() => countUnitContent(rows), [rows]);
  const shown = useMemo(() => filterUnitContent(rows, filter), [rows, filter]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["product_media_admin"] });

  const save = async (patch: Partial<ProductMedia> & Record<string, any>) => {
    if (!sel) return false;
    const { error } = await (supabase.from("product_media" as never) as any).update(patch).eq("model_key", sel.model_key);
    if (error) { toast.error(error.message); return false; }
    setSel({ ...sel, ...patch });
    refresh();
    toast.success("Saved");
    return true;
  };

  const upload = async (f: File) => {
    if (!sel) return;
    if (!(await isAlphaPng(f))) return toast.error("Please upload a transparent PNG cut-out (no white background).");
    const path = `cutouts/${sel.model_key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    const up = await supabase.storage.from("product-media").upload(path, f, { contentType: "image/png", upsert: true });
    if (up.error) return toast.error(up.error.message);
    const url = supabase.storage.from("product-media").getPublicUrl(path).data.publicUrl + `?v=${Date.now()}`;
    // A photo uploaded by hand is never replaced by the automatic finder.
    const ok = await save({ image_url: url, image_status: "ready", image_path: path, photo_origin: "manual", photo_confidence: "exact", needs_review: false } as any);
    if (ok && sel.status !== "approved") setFilter("todo");
  };

  const refetch = async (key: string) => {
    const { data, error } = await supabase.functions.invoke("lookup-ac-unit-specs", { body: { action: "refetch_media", model_codes: [key] } });
    if (error || (data as any)?.error) return toast.error("Fetch failed");
    toast.success("Fetched as draft");
    refresh();
  };

  /** Bulk pre-fill: Samsung units on current price lists with no content yet, one at a time into DRAFT. */
  const prefillSamsung = async () => {
    const { data } = await (supabase.from("supplier_products") as any)
      .select("product_code").eq("brand", "Samsung").eq("product_type", "ac_unit").eq("is_active", true).or("archived.is.null,archived.eq.false");
    const have = new Set(rows.map((r) => r.model_key));
    const keys = [...new Set(((data || []) as any[]).map((r) => normalizeModelCode(r.product_code)).filter((k): k is string => !!k && !have.has(k)))];
    if (!keys.length) return toast.info("All Samsung models already have content.");
    setBatch({ done: 0, total: keys.length });
    for (let i = 0; i < keys.length; i += 2) {
      await ensureUnitContent(keys.slice(i, i + 2));
      setBatch({ done: Math.min(i + 2, keys.length), total: keys.length });
    }
    setBatch(null);
    refresh();
    toast.success(`Pre-filled ${keys.length} Samsung models as drafts`);
  };

  /** "Find photos": exact-model photo lookup, one batch at a time. Results are drafts under To approve with the source shown. */
  const callFindPhoto = async (keys: string[], action: "find" | "rehost" = "find"): Promise<(FindUnitPhotoResult & { image_url?: string })[]> => {
    const { data, error } = await supabase.functions.invoke("find-unit-photo", { body: { model_keys: keys, action } });
    const res = data as FindResponse | null;
    if (error || res?.error) {
      const msg = res?.error || error?.message || "Photo lookup failed";
      return keys.map((model_key) => ({ model_key, status: "error", reason: msg }));
    }
    return res?.results || [];
  };

  const findPhotos = async (only?: string[]) => {
    // Units with no finished photo, plus "not sure" auto photos (looked at again). Hand-uploaded or hand-approved photos are never touched.
    const keys = only ?? (rows as ReviewRow[]).filter((r) => isPhotoLookupDue(r, new Date(), true)).map((r) => r.model_key);
    if (!keys.length) return toast.info("No units need a photo.");
    setFinding({ done: 0, total: keys.length });
    const all: FindUnitPhotoResult[] = [];
    for (let i = 0; i < keys.length; i += 2) {
      all.push(...(await callFindPhoto(keys.slice(i, i + 2))));
      setFinding({ done: Math.min(i + 2, keys.length), total: keys.length });
    }
    setFinding(null);
    refresh();
    const found = all.filter((r) => r.status === "found").length;
    (found ? toast.success : toast.info)(summariseFindPhotos(all));
    // Found photos are cut out and approved straight away, so they now sit under Approved.
    if (found) setFilter("approved");
  };

  /** Copies a photo that only links to another website into our own storage. Returns the new address, or null. */
  const saveLinkedPhoto = async (key: string): Promise<string | null> => {
    setRehosting(true);
    const [res] = await callFindPhoto([key], "rehost");
    setRehosting(false);
    const url = res?.image_url;
    if (!res || (res.status !== "rehosted" && res.status !== "skipped") || !url) {
      toast.error("Could not cut this photo out cleanly, so it was not approved. Use Cut-out PNG instead.");
      return null;
    }
    return url;
  };

  const approve = async () => {
    if (!sel) return;
    const { data } = await supabase.auth.getUser();
    // Approved by hand: the finder never replaces this photo.
    const patch: Record<string, unknown> = { status: "approved", approved_at: new Date().toISOString(), approved_by: data.user?.id };
    if (hasReviewPhoto(sel)) Object.assign(patch, { photo_origin: "manual", photo_confidence: "exact" });
    if (isLinkedPhoto(sel.image_url)) {
      const url = await saveLinkedPhoto(sel.model_key);
      if (!url) return;
      Object.assign(patch, { image_url: url, image_status: "ready", needs_review: false });
    } else if ((sel as ReviewRow).needs_review) {
      patch.needs_review = false;
    }
    save(patch as Partial<ProductMedia>);
  };

  const s = (sel?.specs || {}) as Record<string, any>;
  const h = (sel?.feature_highlight || { title: "", text: "", icon: "inverter" }) as any;
  const editorRef = useRef<HTMLDivElement>(null);
  const selKey = sel?.model_key ?? "";
  const selNeedsPhoto = !!sel && !hasReviewPhoto(sel);
  // On a phone the editor sits under the list. Bring the existing Cut-out PNG control into view.
  useEffect(() => {
    if (!selNeedsPhoto) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) return;
    editorRef.current?.scrollIntoView({ block: "start" });
  }, [selKey, selNeedsPhoto]);

  return (
    <div className="v8-scope space-y-4 p-4 md:p-6">
      <div className="v8-navy flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Unit content</h1>
          <p className="text-sm text-muted-foreground">Pictures, specs and highlights for the "units in this quote" cards. Only approved content reaches clients; until then a simple card shows.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => findPhotos()} disabled={!!finding || !!batch} data-testid="find-photos">
            {finding ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Finding {finding.done}/{finding.total}</> : <><ImageDown className="mr-2 h-4 w-4" />Find photos</>}
          </Button>
          <Button variant="outline" onClick={prefillSamsung} disabled={!!batch || !!finding}>
            {batch ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{batch.done}/{batch.total}</> : <><Wand2 className="mr-2 h-4 w-4" />Pre-fill Samsung (draft)</>}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Unit content">
        {TABS.map((tab) => (
          <Button key={tab.id} size="sm" variant={filter === tab.id ? "default" : "outline"} onClick={() => setFilter(tab.id)} aria-pressed={filter === tab.id} data-testid={`unit-content-tab-${tab.id}`}>
            {tab.label} ({counts[tab.id]})
          </Button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="min-w-0">
          <CardContent className="max-h-[70vh] space-y-1 overflow-auto p-2">
            {isLoading && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
            {shown.map((r) => (
              <button key={r.model_key} onClick={() => setSel(r)} className={`flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-muted ${sel?.model_key === r.model_key ? "bg-muted" : ""}`}>
                <div className="flex h-10 w-14 shrink-0 items-center justify-center rounded bg-sky-50 dark:bg-sky-500/15">{hasReviewPhoto(r) ? <img src={r.image_url!} alt="" className="max-h-9 max-w-12" /> : <span className="text-xs text-muted-foreground">no image</span>}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.display_name || r.model_code}</div>
                  <div className="truncate text-xs text-muted-foreground">{r.model_code}</div>
                </div>
                <Badge variant={r.status === "approved" ? "default" : r.status === "failed" ? "destructive" : "secondary"}>{r.status}</Badge>
              </button>
            ))}
            {!isLoading && !shown.length && <p className="p-3 text-sm text-muted-foreground" data-testid="unit-content-empty">{unitContentEmptyMessage(filter)}</p>}
          </CardContent>
        </Card>
        {sel ? (
          <div ref={editorRef} className="min-w-0">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-lg">{sel.model_code}</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => refetch(sel.model_key)}><RefreshCw className="mr-1 h-4 w-4" />Re-fetch</Button>
                <label id="unit-content-cutout" className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-input bg-background px-3 text-sm text-foreground"><Upload className="mr-1 h-4 w-4" />Cut-out PNG<input type="file" accept="image/png" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
                {sel.status === "approved"
                  ? <Button size="sm" variant="outline" onClick={() => save({ status: "draft", approved_at: null } as any)}><Undo2 className="mr-1 h-4 w-4" />Back to draft</Button>
                  : <Button size="sm" onClick={approve} disabled={rehosting}>{rehosting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}Approve</Button>}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {(sel as any).fetch_error && <p className="rounded bg-red-50 dark:bg-red-500/15 p-2 text-sm text-red-700 dark:text-red-300">Fetch error: {(sel as any).fetch_error}</p>}
              {(sel as any).notes && <p className="rounded bg-amber-50 dark:bg-amber-500/15 p-2 text-sm text-amber-800 dark:text-amber-300">{(sel as any).notes}</p>}
              {sel.image_status === "needs_cutout" && !isLinkedPhoto(sel.image_url) && <p className="rounded bg-amber-50 dark:bg-amber-500/15 p-2 text-sm text-amber-800 dark:text-amber-300">The source image has a background. Upload a transparent PNG cut-out (source: <a className="underline" href={(sel as any).image_source_url} target="_blank" rel="noreferrer">image</a>).</p>}
              {!hasReviewPhoto(sel) && (
                <div className="flex flex-wrap items-center gap-2 rounded bg-sky-50 p-2 text-sm text-sky-950 dark:bg-sky-500/15 dark:text-sky-100">
                  <span className="min-w-0 flex-1">No photo on this draft yet. Use Cut-out PNG above to add one, or let Find photo look by exact model. It then shows under To approve.</span>
                  <Button size="sm" variant="outline" className="min-h-11" disabled={!!finding} onClick={() => findPhotos([sel.model_key])} data-testid="find-photo-one">
                    {finding ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImageDown className="mr-1 h-4 w-4" />}Find photo
                  </Button>
                </div>
              )}
              {hasReviewPhoto(sel) && (sel as ReviewRow).photo_origin === "manual" && (
                <p className="rounded bg-emerald-50 p-2 text-sm text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200" data-testid="photo-pinned">This photo was set by hand, so the automatic finder will not replace it.</p>
              )}
              {hasReviewPhoto(sel) && (sel as ReviewRow).image_source_url && (
                <div className="space-y-2 rounded border bg-white p-3 text-sm dark:bg-transparent" data-testid="photo-source">
                  <div className="flex items-start gap-3">
                    <img src={sel.image_url!} alt="" className="h-20 w-28 shrink-0 rounded border bg-sky-50 object-contain dark:bg-sky-500/15" />
                    <div className="min-w-0">
                      <p className="font-medium">Photo source: {photoSourceLabel((sel as ReviewRow).image_source_url)}</p>
                      <a className="inline-flex min-h-11 items-center gap-1 break-all text-sky-700 underline dark:text-sky-300" href={(sel as ReviewRow).image_source_url ?? undefined} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4 shrink-0" />Open the source page</a>
                    </div>
                  </div>
                  {(sel as ReviewRow).photo_confidence === "not_sure" && (sel as ReviewRow).photo_origin !== "manual" && (
                    <p className="text-xs text-amber-800 dark:text-amber-300" data-testid="photo-not-sure">
                      Not sure this is the exact model (staff only, clients never see this). It is searched again when the unit is next quoted, at most every 30 days{(sel as ReviewRow).last_checked_at ? `, last checked ${new Date((sel as ReviewRow).last_checked_at!).toLocaleDateString("en-ZA")}` : ""}.
                    </p>
                  )}
                  {isLinkedPhoto(sel.image_url) && (
                    <p className="text-xs text-muted-foreground">This photo is only linked from that website. Approving saves a copy to our own storage first, so clients never load it from there.</p>
                  )}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {([["display_name", "Name"], ["subtitle", "Subtitle"], ["product_url", "Product page URL"], ["support_url", "Support page URL"], ["source_label", "Source label"], ["family", "Family"]] as const).map(([k, label]) => (
                  <label key={k} className="text-xs text-muted-foreground">{label}
                    <Input defaultValue={(sel as any)[k] || ""} key={sel.model_key + k} onBlur={(e) => e.target.value !== ((sel as any)[k] || "") && save({ [k]: e.target.value || null } as any)} />
                  </label>
                ))}
              </div>
              <label className="block text-xs text-muted-foreground">Benefit bullets (one per line, 3–5)
                <Textarea key={sel.model_key + "b"} rows={5} defaultValue={(sel.bullets || []).join("\n")} onBlur={(e) => save({ bullets: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 5) })} />
              </label>
              <div className="grid gap-3 sm:grid-cols-4">
                {SPEC_FIELDS.map(([k, label]) => (
                  <label key={k} className="text-xs text-muted-foreground">{label}
                    <Input key={sel.model_key + k} defaultValue={s[k] ?? ""} onBlur={(e) => { const v = e.target.value.trim(); const n = Number(v); save({ specs: { ...s, [k]: v === "" ? null : (/^[\d.]+$/.test(v) && !Number.isNaN(n) ? n : v) } }); }} />
                  </label>
                ))}
                <label className="text-xs text-muted-foreground">Wi-Fi
                  <select key={sel.model_key + "wifi"} className="block h-10 w-full rounded-md border px-2" defaultValue={s.wifi === true ? "yes" : s.wifi === false ? "no" : ""} onChange={(e) => save({ specs: { ...s, wifi: e.target.value === "" ? null : e.target.value === "yes" } })}>
                    <option value="">—</option><option value="yes">Yes</option><option value="no">No</option>
                  </select>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-[140px_1fr_2fr]">
                <label className="text-xs text-muted-foreground">Highlight icon
                  <select key={sel.model_key + "hi"} className="block h-10 w-full rounded-md border px-2" defaultValue={h.icon || "inverter"} onChange={(e) => save({ feature_highlight: { ...h, icon: e.target.value } })}>
                    {ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
                  </select>
                </label>
                <label className="text-xs text-muted-foreground">Signature feature
                  <Input key={sel.model_key + "ht"} defaultValue={h.title || ""} onBlur={(e) => save({ feature_highlight: e.target.value ? { ...h, title: e.target.value } : null })} />
                </label>
                <label className="text-xs text-muted-foreground">What it does for the client (one line)
                  <Input key={sel.model_key + "hx"} defaultValue={h.text || ""} onBlur={(e) => save({ feature_highlight: { ...h, text: e.target.value } })} />
                </label>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <p className="mb-2 text-xs text-muted-foreground">Preview (as the client sees it once approved)</p>
                <QuoteUnitCardsView cards={[{ modelKey: sel.model_key, modelCode: sel.model_code, quantity: 1, rooms: ["Room"], media: { ...sel, status: "approved" }, brand: sel.brand || null, btu: null, refrigerant: null, name: sel.display_name || sel.model_code }]} />
              </div>
            </CardContent>
          </Card>
          </div>
        ) : (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">Pick a model to review it.</CardContent></Card>
        )}
      </div>
    </div>
  );
}
