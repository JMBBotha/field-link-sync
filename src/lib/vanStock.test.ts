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

  it("starts each van with the editable default pars", () => {
    expect(DEFAULT_VAN_PARS.map((p) => p.item_label)).toEqual([
      "Copper pipe 1/4", "Copper pipe 3/8", "Copper pipe 1/2", "Copper pipe 5/8",
      "Brackets", "R32", "R410A", "Drain pipe", "Cable", "Tape", "Lagging",
    ]);
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "R32")?.stock_unit).toBe("kg");
    expect(DEFAULT_VAN_PARS.find((p) => p.item_label === "Copper pipe 1/4")?.stock_unit).toBe("m");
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
