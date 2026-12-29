/** Van stock P1. Quantities only. Null location on a movement means the warehouse. */

export const MASSAIR_CT_ID = "361bf031-9cdb-4d7f-9bde-9eb95fa4725e";
export const MASSAIR_IND_ID = "7b0a1ac1-de4c-57c2-9274-49afe4344719";

export const WAREHOUSE_NAME = "Warehouse (Blackheath)";
export const VAN_NAMES = ["Van 1", "Van 2"] as const;

export interface DefaultPar {
  item_label: string;
  stock_unit: "each" | "m" | "kg" | "l" | "roll";
  par_qty: number;
}

/** Sensible starting pars per van. Johan can edit every line. */
export const DEFAULT_VAN_PARS: DefaultPar[] = [
  { item_label: "Copper pipe 1/4", stock_unit: "m", par_qty: 30 },
  { item_label: "Copper pipe 3/8", stock_unit: "m", par_qty: 30 },
  { item_label: "Copper pipe 1/2", stock_unit: "m", par_qty: 15 },
  { item_label: "Copper pipe 5/8", stock_unit: "m", par_qty: 15 },
  { item_label: "Brackets", stock_unit: "each", par_qty: 4 },
  { item_label: "R32", stock_unit: "kg", par_qty: 5 },
  { item_label: "R410A", stock_unit: "kg", par_qty: 5 },
  { item_label: "Drain pipe", stock_unit: "m", par_qty: 20 },
  { item_label: "Cable", stock_unit: "m", par_qty: 30 },
  { item_label: "Tape", stock_unit: "roll", par_qty: 6 },
  { item_label: "Lagging", stock_unit: "m", par_qty: 20 },
];

export interface VanLocation {
  id: string;
  name: string;
  kind: "warehouse" | "van";
  assigned_profile_id?: string | null;
  assigned_name?: string | null;
}

export interface VanLine {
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

export interface WarehouseLine {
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
