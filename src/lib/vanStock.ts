/** Van stock P1. Quantities only. Null location on a movement means the warehouse. */

export const MASSAIR_CT_ID = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
export const MASSAIR_IND_ID = "7b0a1ac1-de4c-57c2-9274-49afe4344719";

export const WAREHOUSE_NAME = "Warehouse (Blackheath)";
export const VAN_NAMES = ["Van 1", "Van 2"] as const;
export const SUPPLIER_REF = "Sir Air";

export const VAN_CATEGORIES = ["Pipe", "Insulation", "Fittings", "Brackets", "Gas", "Drain", "Electrical", "Trunking", "Consumables"] as const;
export type VanCategory = (typeof VAN_CATEGORIES)[number];

export interface VanCatalogItem {
  item_label: string;
  spec: string;
  category: VanCategory;
  stock_unit: "each" | "m" | "kg" | "l" | "roll";
  pack_size: number;
  pack_label: string;
  supplier_ref: string;
  /** Last-known supplier cost excl VAT, per stock unit. Not a quote price. */
  cost_excl: number;
  par_qty: number;
}

const sir = SUPPLIER_REF;
const perM = (packCost: number, pack: number) => Math.round((packCost / pack) * 10000) / 10000;
const perKg = (packCost: number, kg: number) => Math.round((packCost / kg) * 10000) / 10000;

/**
 * Sir Air list, 2–9 Nov 2026. Installer-van items only.
 * Pars are for one van doing about 1 to 3 split installs a day. Every par is editable.
 * Quote prices are not taken from this list.
 */
export const DEFAULT_VAN_PARS: VanCatalogItem[] = [
  { item_label: "Copper pipe 1/4", spec: "Soft drawn, 15 m coil", category: "Pipe", stock_unit: "m", pack_size: 15, pack_label: "15 m coil", supplier_ref: sir, cost_excl: perM(778.26, 15), par_qty: 30 },
  { item_label: "Copper pipe 3/8", spec: "Soft drawn, 18 m coil", category: "Pipe", stock_unit: "m", pack_size: 18, pack_label: "18 m coil", supplier_ref: sir, cost_excl: perM(1456.52, 18), par_qty: 36 },
  { item_label: "Copper pipe 1/2", spec: "Soft drawn, 15 m coil", category: "Pipe", stock_unit: "m", pack_size: 15, pack_label: "15 m coil", supplier_ref: sir, cost_excl: perM(1665.22, 15), par_qty: 15 },
  { item_label: "Copper pipe 5/8", spec: "Soft drawn, 15 m coil", category: "Pipe", stock_unit: "m", pack_size: 15, pack_label: "15 m coil", supplier_ref: sir, cost_excl: perM(2130.43, 15), par_qty: 15 },
  { item_label: "Aluminium pipe 1/4", spec: "3003, 25 m coil", category: "Pipe", stock_unit: "m", pack_size: 25, pack_label: "25 m coil", supplier_ref: sir, cost_excl: perM(217.39, 25), par_qty: 25 },
  { item_label: "Aluminium pipe 3/8", spec: "3003, 25 m coil", category: "Pipe", stock_unit: "m", pack_size: 25, pack_label: "25 m coil", supplier_ref: sir, cost_excl: perM(304.35, 25), par_qty: 25 },
  { item_label: "Aluminium pipe 1/2", spec: "3003, 25 m coil", category: "Pipe", stock_unit: "m", pack_size: 25, pack_label: "25 m coil", supplier_ref: sir, cost_excl: perM(521.74, 25), par_qty: 15 },
  { item_label: "Aluminium pipe 5/8", spec: "3003, 25 m coil", category: "Pipe", stock_unit: "m", pack_size: 25, pack_label: "25 m coil", supplier_ref: sir, cost_excl: perM(652.17, 25), par_qty: 15 },
  { item_label: "3 m copper kit 1/4 + 3/8", spec: "1/4 (0.7 mm) + 3/8 (0.75 mm)", category: "Pipe", stock_unit: "each", pack_size: 1, pack_label: "kit", supplier_ref: sir, cost_excl: 434.78, par_qty: 2 },
  { item_label: "3 m copper kit 1/4 + 1/2", spec: "1/4 (0.7 mm) + 1/2 (0.75 mm)", category: "Pipe", stock_unit: "each", pack_size: 1, pack_label: "kit", supplier_ref: sir, cost_excl: 565.22, par_qty: 1 },
  { item_label: "3 m copper kit 1/4 + 5/8", spec: "1/4 (0.7 mm) + 5/8 (0.8 mm)", category: "Pipe", stock_unit: "each", pack_size: 1, pack_label: "kit", supplier_ref: sir, cost_excl: 652.17, par_qty: 1 },
  { item_label: "3 m copper kit 3/8 + 5/8", spec: "3/8 (0.75 mm) + 5/8 (0.8 mm)", category: "Pipe", stock_unit: "each", pack_size: 1, pack_label: "kit", supplier_ref: sir, cost_excl: 739.13, par_qty: 1 },

  { item_label: "Insulation 1/4 × 3/8", spec: "1/4 pipe, 3/8 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 11.3, par_qty: 8 },
  { item_label: "Insulation 1/4 × 1/4", spec: "1/4 pipe, 1/4 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 13.04, par_qty: 4 },
  { item_label: "Insulation 3/8 × 1/4", spec: "3/8 pipe, 1/4 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 15.65, par_qty: 6 },
  { item_label: "Insulation 3/8 × 3/8", spec: "3/8 pipe, 3/8 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 15.65, par_qty: 6 },
  { item_label: "Insulation 1/2 × 1/4", spec: "1/2 pipe, 1/4 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 17.39, par_qty: 4 },
  { item_label: "Insulation 1/2 × 3/8", spec: "1/2 pipe, 3/8 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 19.13, par_qty: 4 },
  { item_label: "Insulation 5/8 × 1/4", spec: "5/8 pipe, 1/4 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 21.74, par_qty: 3 },
  { item_label: "Insulation 5/8 × 3/8", spec: "5/8 pipe, 3/8 wall", category: "Insulation", stock_unit: "each", pack_size: 1, pack_label: "length", supplier_ref: sir, cost_excl: 21.74, par_qty: 3 },

  { item_label: "Flare nut 1/4", spec: "Copper nut 1/4", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 8.7, par_qty: 10 },
  { item_label: "Flare nut 3/8", spec: "Copper nut 3/8", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 15.65, par_qty: 10 },
  { item_label: "Flare nut 1/2", spec: "Copper nut 1/2", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 17.39, par_qty: 6 },
  { item_label: "Flare nut 5/8", spec: "Copper nut 5/8", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 29.57, par_qty: 6 },
  { item_label: "Copper union 1/4", spec: "Union 1/4", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 10.43, par_qty: 4 },
  { item_label: "Copper union 3/8", spec: "Union 3/8", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 17.39, par_qty: 4 },
  { item_label: "Copper union 1/2", spec: "Union 1/2", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 21.74, par_qty: 2 },
  { item_label: "Copper union 5/8", spec: "Union 5/8", category: "Fittings", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 34.78, par_qty: 2 },

  { item_label: "Cantilever bracket 450", spec: "Powder-coated 450 mm wrap-around", category: "Brackets", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 200, par_qty: 2 },
  { item_label: "Cantilever bracket 550", spec: "Powder-coated 550 mm wrap-around", category: "Brackets", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 226.09, par_qty: 2 },
  { item_label: "Cantilever bracket 650", spec: "Powder-coated 650 mm wrap-around", category: "Brackets", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 252.17, par_qty: 1 },

  { item_label: "R32", spec: "Cylinders 3 kg and 9.5 kg", category: "Gas", stock_unit: "kg", pack_size: 9.5, pack_label: "9.5 kg cylinder", supplier_ref: sir, cost_excl: perKg(2217.39, 9.5), par_qty: 3 },
  { item_label: "R410A", spec: "Cylinders 2.8 kg and 11.3 kg, 800 g can", category: "Gas", stock_unit: "kg", pack_size: 11.3, pack_label: "11.3 kg cylinder", supplier_ref: sir, cost_excl: perKg(2130.43, 11.3), par_qty: 3 },

  { item_label: "Condensate pump SP1000E", spec: "Up to 30 000 BTU", category: "Drain", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 826.09, par_qty: 1 },
  { item_label: "Condensate tubing 6 mm", spec: "Clear tubing, price per metre", category: "Drain", stock_unit: "m", pack_size: 1, pack_label: "metre", supplier_ref: sir, cost_excl: 13.04, par_qty: 10 },

  { item_label: "Cabtyre 3 core", spec: "White, 50 m roll", category: "Electrical", stock_unit: "m", pack_size: 50, pack_label: "50 m roll", supplier_ref: sir, cost_excl: perM(913.04, 50), par_qty: 20 },
  { item_label: "Cabtyre 5 core", spec: "Black, 50 m roll", category: "Electrical", stock_unit: "m", pack_size: 50, pack_label: "50 m roll", supplier_ref: sir, cost_excl: perM(1695.65, 50), par_qty: 10 },
  { item_label: "Circuit breaker 20A", spec: "20A 1 pole DIN rail", category: "Electrical", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 23.04, par_qty: 2 },
  { item_label: "Circuit breaker 25A", spec: "25A 1 pole DIN rail", category: "Electrical", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 23.91, par_qty: 1 },
  { item_label: "Connector strip 15A", spec: "Black 15A", category: "Electrical", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 8.7, par_qty: 4 },
  { item_label: "Connector strip 30A", spec: "Black 30A", category: "Electrical", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 13.04, par_qty: 2 },
  { item_label: "Plug top 3 pin", spec: "3 pin", category: "Electrical", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 20.87, par_qty: 2 },

  { item_label: "Cable ties 198 mm", spec: "T50R 198 × 4.7 mm, pack of 100", category: "Consumables", stock_unit: "each", pack_size: 100, pack_label: "pack of 100", supplier_ref: sir, cost_excl: 0.4348, par_qty: 50 },
  { item_label: "Cable ties 300 mm", spec: "T50R 300 × 4.7 mm, pack of 100", category: "Consumables", stock_unit: "each", pack_size: 100, pack_label: "pack of 100", supplier_ref: sir, cost_excl: 0.6522, par_qty: 20 },
  { item_label: "Nail-in anchor 6 × 55", spec: "6 × 55 mm", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 138.26, par_qty: 40 },
  { item_label: "Cable saddle 8 mm", spec: "PVC round clip 8 mm", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 33.91, par_qty: 20 },
  { item_label: "Cable saddle 20 mm", spec: "PVC round clip 20 mm", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 43.48, par_qty: 10 },
  { item_label: "Insulation tape black", spec: "Black, 20 m roll", category: "Consumables", stock_unit: "roll", pack_size: 1, pack_label: "20 m roll", supplier_ref: sir, cost_excl: 21.74, par_qty: 3 },
  { item_label: "Insulation tape white", spec: "White, 20 m roll", category: "Consumables", stock_unit: "roll", pack_size: 1, pack_label: "20 m roll", supplier_ref: sir, cost_excl: 21.74, par_qty: 2 },
  { item_label: "Aluminium foil tape", spec: "50 mm × 30 m", category: "Consumables", stock_unit: "roll", pack_size: 1, pack_label: "30 m roll", supplier_ref: sir, cost_excl: 86.96, par_qty: 2 },
  { item_label: "Trunking 100 × 40", spec: "100 mm × 40 mm × 3 m", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "3 m length", supplier_ref: sir, cost_excl: 104.35, par_qty: 2 },
  { item_label: "Trunking 40 × 40", spec: "40 mm × 40 mm × 3 m", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "3 m length", supplier_ref: sir, cost_excl: 42.61, par_qty: 2 },
  { item_label: "Trunking 16 × 16", spec: "16 mm × 16 mm × 3 m", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "3 m length", supplier_ref: sir, cost_excl: 17.39, par_qty: 2 },
  { item_label: "Trunking stop end 100 × 40", spec: "Stop end for 100 mm × 40 mm trunking", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 21.74, par_qty: 4 },
  { item_label: "Conduit 20 mm", spec: "20 mm × 3 m", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "3 m length", supplier_ref: sir, cost_excl: 17.39, par_qty: 2 },
  { item_label: "Conduit coupler 20 mm", spec: "Joiner for 20 mm conduit", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 1.74, par_qty: 6 },
  { item_label: "Conduit elbow 20 mm", spec: "Bend for 20 mm conduit", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 4.35, par_qty: 4 },
  { item_label: "Conduit tee 20 mm", spec: "Tee for 20 mm conduit", category: "Trunking", stock_unit: "each", pack_size: 1, pack_label: "each", supplier_ref: sir, cost_excl: 5.22, par_qty: 2 },
  { item_label: "MAPP gas", spec: "453.6 g can", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "can", supplier_ref: sir, cost_excl: 104.35, par_qty: 2 },
  { item_label: "Silver solder", spec: "1.5 mm flux coated", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "rod", supplier_ref: sir, cost_excl: 169.57, par_qty: 2 },
  { item_label: "Coil cleaner 1 L", spec: "Acid condenser cleaner, 1 L", category: "Consumables", stock_unit: "each", pack_size: 1, pack_label: "1 L bottle", supplier_ref: sir, cost_excl: 100, par_qty: 1 },
];

export interface VanLocation {
  id: string;
  name: string;
  kind: "warehouse" | "van";
  assigned_profile_id?: string | null;
  assigned_name?: string | null;
}

export interface VanItemDetail {
  spec?: string | null;
  category?: string | null;
  pack_size?: number | null;
  pack_label?: string | null;
  supplier_ref?: string | null;
}

export interface VanLine extends VanItemDetail {
  location_id: string;
  location_name: string;
  stock_item_id: string | null;
  item_label: string;
  stock_unit: string;
  par_qty: number;
  qty: number;
  short: number;
  warehouse_qty?: number;
  par_id?: string;
}

export interface WarehouseLine extends VanItemDetail {
  stock_item_id: string;
  item_label: string;
  stock_unit: string;
  qty: number;
}

export interface VanBoard {
  warehouse: VanLocation | null;
  vans: VanLocation[];
  warehouse_lines: WarehouseLine[];
  van_lines: VanLine[];
  top_up: VanLine[];
  techs: { id: string; name: string }[];
}

export function unitLabel(unit: string, qty: number): string {
  const n = Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 1000) / 1000);
  if (unit === "m") return `${n} m`;
  if (unit === "kg") return `${n} kg`;
  if (unit === "l") return `${n} L`;
  if (unit === "roll") return `${n} roll${qty === 1 ? "" : "s"}`;
  return `${n}`;
}

export function itemDetailLine(item: VanItemDetail & { stock_unit?: string }): string {
  const pack = item.pack_label && !(item.spec || "").includes(item.pack_label) ? `pack ${item.pack_label}` : null;
  return [item.spec, item.stock_unit ? `unit ${item.stock_unit}` : null, pack, item.supplier_ref].filter(Boolean).join(" · ");
}

export function groupByCategory<T extends { category?: string | null }>(rows: T[]): { category: string; rows: T[] }[] {
  const order = [...VAN_CATEGORIES, "Other"];
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.category && (VAN_CATEGORIES as readonly string[]).includes(row.category) ? row.category : "Other";
    const list = map.get(key) || [];
    list.push(row);
    map.set(key, list);
  }
  return order.filter((c) => map.has(c)).map((category) => ({ category, rows: map.get(category)! }));
}

export function topUpCount(lines: VanLine[] | null | undefined): number {
  return (lines || []).filter((l) => Number(l.short) > 0).length;
}

export function vansToTopUpLabel(count: number): string {
  if (count <= 0) return "Vans to top up · none";
  return count === 1 ? "Vans to top up · 1 line" : `Vans to top up · ${count} lines`;
}

export function transferError(qty: number, warehouseQty: number, unit: string): string | null {
  if (!(qty > 0)) return "Enter a quantity to move.";
  if (qty > warehouseQty + 1e-9) return `Warehouse has only ${unitLabel(unit, warehouseQty)}.`;
  return null;
}

/** Company pool total does not change when stock moves from warehouse to a van. */
export function afterTransfer(warehouseQty: number, vanQty: number, qty: number): { warehouse: number; van: number; company: number } {
  return {
    warehouse: Math.round((warehouseQty - qty) * 1000) / 1000,
    van: Math.round((vanQty + qty) * 1000) / 1000,
    company: Math.round((warehouseQty + vanQty) * 1000) / 1000,
  };
}

export function isMassairCt(companyId: string | null | undefined): boolean {
  return companyId === MASSAIR_CT_ID;
}
