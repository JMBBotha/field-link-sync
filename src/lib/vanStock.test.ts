import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  DEFAULT_VAN_PARS,
  MASSAIR_CT_ID,
  MASSAIR_IND_ID,
  VAN_NAMES,
  WAREHOUSE_NAME,
  afterTransfer,
  isMassairCt,
  topUpCount,
  transferError,
  vansToTopUpLabel,
} from "./vanStock";

describe("van stock P1", () => {
  it("seeds Massair CT names and leaves Massair Ind CC out", () => {
    expect(WAREHOUSE_NAME).toBe("Warehouse (Blackheath)");
    expect([...VAN_NAMES]).toEqual(["Van 1", "Van 2"]);
    expect(isMassairCt(MASSAIR_CT_ID)).toBe(true);
    expect(isMassairCt(MASSAIR_IND_ID)).toBe(false);
    const sql = readFileSync("supabase/migrations/20261229140000_van_stock_p1.sql", "utf8");
    expect(sql).toContain(MASSAIR_CT_ID);
    expect(sql).toContain("Warehouse (Blackheath)");
    expect(sql).toContain("'Van 1'");
    expect(sql).toContain("'Van 2'");
    expect(sql).toContain("Massair Ind CC is not written");
    expect(sql).not.toMatch(/INSERT INTO public\.stock_locations[\s\S]*7b0a1ac1-de4c-57c2-9274-49afe4344719/);
  });

  it("starts each van with the Sir Air installer list and editable pars", () => {
    const labels = DEFAULT_VAN_PARS.map((p) => p.item_label);
    expect(labels).toContain("Copper pipe 1/4");
    expect(labels).toContain("Copper pipe 3/8");
    expect(labels).toContain("Aluminium pipe 5/8");
    expect(labels).toContain("3 m copper kit 1/4 + 3/8");
    expect(labels).toContain("Flare nut 1/4");
    expect(labels).toContain("Copper union 3/8");
    expect(labels).toContain("Insulation 1/4 × 3/8");
    expect(labels).toContain("Cantilever bracket 450");
    expect(labels).toContain("Cantilever bracket 650");
    expect(labels).toContain("Condensate pump SP1000E");
    expect(labels).toContain("Condensate tubing 6 mm");
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Copper pipe 3/8")).toMatchObject({ stock_unit: "m", pack_size: 18, pack_label: "18 m coil", supplier_ref: "Sir Air" });
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "R32")).toMatchObject({ stock_unit: "kg", spec: "Cylinders 3 kg and 9.5 kg" });
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "R410A")?.spec).toMatch(/2\.8 kg and 11\.3 kg/);
    expect(DEFAULT_VAN_PARS.every((p) => p.supplier_ref === "Sir Air" && p.par_qty >= 0)).toBe(true);
    expect(new Set(DEFAULT_VAN_PARS.map((p) => p.category))).toEqual(new Set(["Pipe", "Insulation", "Fittings", "Brackets", "Gas", "Drain", "Electrical", "Trunking", "Consumables"]));
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Trunking 100 × 40")).toMatchObject({ par_qty: 2, cost_excl: 104.35, category: "Trunking" });
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Trunking 16 × 16")).toMatchObject({ par_qty: 2, cost_excl: 17.39 });
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Trunking stop end 100 × 40")).toMatchObject({ par_qty: 4, cost_excl: 21.74 });
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Trunking 40 × 40")?.category).toBe("Trunking");
    expect(DEFAULT_VAN_PARS.some((p) => p.item_label === "Conduit elbow 20 mm")).toBe(true);
    expect(DEFAULT_VAN_PARS.some((p) => p.item_label === "Conduit coupler 20 mm")).toBe(true);
    const joined = labels.join(" ");
    expect(joined).not.toMatch(/R134a|R22|R290|R404|R407|R507|R600a|Compressor/);
    const sql = readFileSync("supabase/migrations/20261229160000_van_stock_sir_air_items.sql", "utf8");
    expect(sql).toContain(MASSAIR_CT_ID);
    expect(sql).toContain("Sir Air");
    expect(sql).not.toMatch(/INSERT INTO public\.supplier_products|UPDATE public\.supplier_products/);
    expect(sql).not.toContain("7b0a1ac1-de4c-57c2-9274-49afe4344719");
    expect(DEFAULT_VAN_PARS).toHaveLength(61);
  });

  it("a warehouse-to-van move keeps the company total", () => {
    expect(afterTransfer(40, 5, 10)).toEqual({ warehouse: 30, van: 15, company: 45 });
    expect(transferError(12, 10, "m")).toMatch(/Warehouse has only/);
    expect(transferError(0, 10, "m")).toMatch(/quantity/);
    expect(transferError(4, 10, "m")).toBeNull();
  });

  it("counts top-up lines and labels the Home line", () => {
    expect(topUpCount([{ short: 2 }, { short: 0 }, { short: 1 }] as never)).toBe(2);
    expect(vansToTopUpLabel(0)).toBe("Vans to top up · none");
    expect(vansToTopUpLabel(3)).toBe("Vans to top up · 3 lines");
  });

  it("does not change tech job sheets or job costing in P1", () => {
    const sheet = readFileSync("src/pages/FieldJobSheetPage.tsx", "utf8");
    const cost = readFileSync("supabase/migrations/20261105150000_stock_doc_match.sql", "utf8");
    expect(sheet).not.toMatch(/van-stock|stock_transfer_to_van|Used from the van/);
    expect(cost).toContain("material_cost_excl");
    const p1 = readFileSync("supabase/migrations/20261229140000_van_stock_p1.sql", "utf8");
    expect(p1).not.toContain("job_stock_cost");
    expect(p1).toContain("kind IN ('receive', 'allocate', 'use', 'adjust', 'return', 'transfer')");
    expect(p1).toContain("Null means the warehouse");
  });
});
