/**
 * Install template editor helpers (preview, 29 Dec 2026).
 *
 * The standard install templates (install_templates + install_template_items)
 * say which materials Field Lynk adds when an AC unit of a given BTU size is
 * put on a quote. These helpers turn the stored rows into plain editable
 * lines and back again, using exactly the same quantity rule as
 * planStandardInstall, so what the editor shows is what a new quote gets.
 *
 * Quantity rule used by quotes (planStandardInstall):
 *  - piping kit: default_length_m metres (3 m when empty)
 *  - length item (trunking, drain pipe): default_length_m metres when set,
 *    otherwise default_qty supplier lengths × the supplier length
 *  - everything else: default_qty pieces
 */
import type { InstallRole, InstallTemplate, InstallTemplateItem } from "@/lib/installTemplates";

export interface EditorProduct {
  id: string;
  product_code: string | null;
  short_name?: string | null;
  name?: string | null;
  description?: string | null;
  product_category?: string | null;
  sold_in_length?: boolean | null;
  unit_length?: number | string | null;
}

export interface EditorBundle { id: string; name: string; bundle_type?: string | null; is_active?: boolean | null; min_btu?: number | null; max_btu?: number | null }

/** One editable line in the editor. */
export interface EditLine {
  /** Existing install_template_items.id, or null for a line added in this edit. */
  id: string | null;
  /** Local key for React lists. */
  key: string;
  role: InstallRole;
  bundle_id: string | null;
  product_code: string | null;
  /** Metres for the kit and length items, pieces otherwise. */
  qty: number;
  /** false = kept in the template but not added to quotes. */
  included: boolean;
}

export const codeKey = (c: string | null | undefined) => String(c || "").trim().toUpperCase();

export function isLengthProduct(p: EditorProduct | null | undefined): boolean {
  return !!p?.sold_in_length && Number(p?.unit_length) > 0;
}

export function productName(p: EditorProduct | null | undefined, fallback = ""): string {
  if (!p) return fallback;
  const raw = String(p.short_name || p.name || p.description || p.product_code || fallback).trim();
  // Supplier names often repeat the group: "PVC Trunking - PVC Trunking 100 x 40 x 3mtr".
  const parts = raw.split(" - ");
  if (parts.length === 2 && parts[1].toLowerCase().startsWith(parts[0].toLowerCase().slice(0, 6))) return parts[1].trim();
  return raw;
}

/** Short label for a unit size: "9K" from the name, else from the BTU range. */
export function sizeLabel(t: Pick<InstallTemplate, "name" | "min_btu" | "max_btu">): string {
  const m = /(\d+)\s*K\b/i.exec(t.name || "");
  if (m) return `${m[1]}K`;
  return `${Math.round(t.min_btu / 1000)}–${Math.round(t.max_btu / 1000)}K`;
}

export function btuRangeLabel(t: Pick<InstallTemplate, "min_btu" | "max_btu">): string {
  return `${Number(t.min_btu).toLocaleString("en-ZA").replace(/,/g, " ")} – ${Number(t.max_btu).toLocaleString("en-ZA").replace(/,/g, " ")} BTU`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Stored item → editable line (qty in the unit the quote uses). */
export function toEditLine(it: InstallTemplateItem, products: EditorProduct[]): EditLine {
  const base = { id: it.id, key: it.id, role: it.role, bundle_id: it.bundle_id, product_code: it.product_code, included: it.included !== false };
  if (it.role === "piping_kit") return { ...base, qty: Number(it.default_length_m) > 0 ? Number(it.default_length_m) : 3 };
  const p = products.find((x) => codeKey(x.product_code) === codeKey(it.product_code));
  if (isLengthProduct(p)) {
    const m = Number(it.default_length_m) > 0 ? Number(it.default_length_m) : (Number(it.default_qty) || 1) * Number(p!.unit_length);
    return { ...base, qty: round2(m) };
  }
  return { ...base, qty: Number(it.default_qty) || 1 };
}

export function toEditLines(t: InstallTemplate, products: EditorProduct[]): EditLine[] {
  return [...t.items].sort((a, b) => a.sort_order - b.sort_order).map((it) => toEditLine(it, products));
}

/** Editable line → stored columns. */
export function toStored(line: EditLine, products: EditorProduct[], sortOrder: number) {
  const qty = round2(Number(line.qty) || 0);
  if (line.role === "piping_kit") {
    return { role: line.role, bundle_id: line.bundle_id, product_code: null, default_qty: 1, default_length_m: qty, included: line.included, sort_order: sortOrder };
  }
  const p = products.find((x) => codeKey(x.product_code) === codeKey(line.product_code));
  if (isLengthProduct(p)) {
    return { role: line.role, bundle_id: null, product_code: line.product_code, default_qty: 1, default_length_m: qty, included: line.included, sort_order: sortOrder };
  }
  return { role: line.role, bundle_id: null, product_code: line.product_code, default_qty: qty, default_length_m: null, included: line.included, sort_order: sortOrder };
}

export function unitLabel(line: EditLine, products: EditorProduct[]): "m" | "pcs" {
  if (line.role === "piping_kit") return "m";
  const p = products.find((x) => codeKey(x.product_code) === codeKey(line.product_code));
  return isLengthProduct(p) ? "m" : "pcs";
}

export function lineName(line: EditLine, products: EditorProduct[], bundles: EditorBundle[]): string {
  if (line.role === "piping_kit") {
    const b = bundles.find((x) => x.id === line.bundle_id);
    return b ? `Piping kit: ${b.name}` : "Piping kit (picked by unit size)";
  }
  const p = products.find((x) => codeKey(x.product_code) === codeKey(line.product_code));
  return productName(p, line.product_code || "Item");
}

/** Role for a newly added catalogue item, from its code. */
export function roleForProduct(code: string | null | undefined): InstallRole {
  const c = codeKey(code);
  if (/^BRAC/.test(c)) return "bracket";
  if (/^TRUNKCAP/.test(c)) return "trunking_endcap";
  if (/^TRUNK/.test(c)) return "trunking_main";
  if (/^DPIPE|^DRAIN/.test(c)) return "drain_pipe";
  if (/^ELB/.test(c)) return "drain_bend";
  if (/^CAB/.test(c)) return "cable_interconnect";
  return "other";
}

/** Plain check before saving. Returns a message, or null when the lines are fine. */
export function validateLines(lines: EditLine[]): string | null {
  if (!lines.length) return "Add at least one material line.";
  const seen = new Set<string>();
  let kits = 0;
  for (const l of lines) {
    const q = Number(l.qty);
    if (!Number.isFinite(q) || q <= 0) return "Every quantity must be more than 0.";
    if (q > 1000) return "A quantity can't be more than 1000.";
    if (l.role === "piping_kit") { kits++; continue; }
    const c = codeKey(l.product_code);
    if (!c) return "Every line needs a material from the price list.";
    if (seen.has(c)) return `${c} is on the list twice.`;
    seen.add(c);
  }
  if (kits > 1) return "Only one piping kit per unit size.";
  return null;
}

export function linesChanged(a: EditLine[], b: EditLine[]): boolean {
  const norm = (ls: EditLine[]) => JSON.stringify(ls.map((l) => [l.id, l.role, l.bundle_id, codeKey(l.product_code), round2(Number(l.qty) || 0), l.included]));
  return norm(a) !== norm(b);
}

export interface SavePlan {
  updates: { id: string; row: ReturnType<typeof toStored> }[];
  inserts: ReturnType<typeof toStored>[];
  deletes: string[];
}

/** What to write: changed/kept rows updated, new rows inserted, removed rows deleted. */
export function planSave(original: EditLine[], edited: EditLine[], products: EditorProduct[]): SavePlan {
  const keptIds = new Set(edited.map((l) => l.id).filter(Boolean) as string[]);
  const updates: SavePlan["updates"] = [];
  const inserts: SavePlan["inserts"] = [];
  edited.forEach((l, i) => {
    const row = toStored(l, products, i + 1);
    if (l.id) updates.push({ id: l.id, row });
    else inserts.push(row);
  });
  const deletes = original.map((l) => l.id).filter((id): id is string => !!id && !keptIds.has(id));
  return { updates, inserts, deletes };
}
