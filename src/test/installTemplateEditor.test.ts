import { describe, it, expect } from "vitest";
import {
  linesChanged, planSave, productName, roleForProduct, sizeLabel, toEditLines, toStored, unitLabel, validateLines,
  type EditorProduct,
} from "@/lib/installTemplateEditor";
import { planStandardInstall } from "@/lib/mandy/quoteOps";
import type { InstallTemplate } from "@/lib/installTemplates";

const prod = (code: string, name: string, extra: any = {}) => ({
  id: code, product_code: code, short_name: name, product_category: "Consumables", category: "Consumables",
  cost_price: 10, cost_excl_vat: 10, default_markup_percent: 100, supplier_name: "X", ...extra,
}) as any;
const PRODUCTS: EditorProduct[] = [
  prod("BRAC01", "Galvanized Brackets - Galvanized Brackets 450mm (Per Set)"),
  prod("TRUNK01", "PVC Trunking - PVC Trunking 100 x 40 x 3mtr", { sold_in_length: true, unit_length: 3 }),
  prod("DPIPE01", "PVC Pipe - PVC Pipe 20mm x 4mtr", { sold_in_length: true, unit_length: 4 }),
  prod("ELB001", "PVC Elbow - PVC Elbow 20mm"),
  prod("CAT003", "Cable Ties T50I Black"),
];
const T12: InstallTemplate = {
  id: "t12", name: "Standard install 12K", min_btu: 11000, max_btu: 13000, is_active: true, sort_order: 2,
  items: [
    { id: "k", role: "piping_kit", bundle_id: "kit12", product_code: null, default_qty: 1, default_length_m: 3, included: true, sort_order: 1 },
    { id: "b", role: "bracket", bundle_id: null, product_code: "BRAC01", default_qty: 1, default_length_m: null, included: true, sort_order: 2 },
    { id: "t", role: "trunking_main", bundle_id: null, product_code: "TRUNK01", default_qty: 1, default_length_m: null, included: true, sort_order: 3 },
    { id: "d", role: "drain_pipe", bundle_id: null, product_code: "DPIPE01", default_qty: 1, default_length_m: null, included: true, sort_order: 4 },
    { id: "e", role: "drain_bend", bundle_id: null, product_code: "ELB001", default_qty: 3, default_length_m: null, included: true, sort_order: 5 },
  ],
};

describe("install template editor", () => {
  it("shows quantities in the units quotes use: kit and length items in metres, others in pieces", () => {
    const lines = toEditLines(T12, PRODUCTS);
    expect(lines.map((l) => [l.role, l.qty, unitLabel(l, PRODUCTS)])).toEqual([
      ["piping_kit", 3, "m"], ["bracket", 1, "pcs"], ["trunking_main", 3, "m"], ["drain_pipe", 4, "m"], ["drain_bend", 3, "pcs"],
    ]);
  });

  it("saving unchanged lines keeps what new quotes get the same", () => {
    const lines = toEditLines(T12, PRODUCTS);
    const stored = lines.map((l, i) => ({ ...toStored(l, PRODUCTS, i + 1), id: l.id! }));
    const unit = prod("U12", "Samsung 12K", { product_category: "Air Conditioning", btu_rating: 12000 });
    const kits = [{ id: "kit12", name: "12K kit" }] as any;
    const before = planStandardInstall(unit, [T12], kits, PRODUCTS as any);
    const after = planStandardInstall(unit, [{ ...T12, items: stored as any }], kits, PRODUCTS as any);
    expect(after.lines.map((l) => [l.product.product_code, l.qty])).toEqual(before.lines.map((l) => [l.product.product_code, l.qty]));
    expect(after.kitLength).toBe(before.kitLength);
  });

  it("a changed quantity, a removed line and an added line reach the next quote", () => {
    const lines = toEditLines(T12, PRODUCTS)
      .map((l) => (l.product_code === "ELB001" ? { ...l, qty: 4 } : l))
      .filter((l) => l.product_code !== "DPIPE01")
      .concat([{ id: null, key: "n", role: roleForProduct("CAT003"), bundle_id: null, product_code: "CAT003", qty: 2, included: true }]);
    const plan = planSave(toEditLines(T12, PRODUCTS), lines, PRODUCTS);
    expect(plan.deletes).toEqual(["d"]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]).toMatchObject({ product_code: "CAT003", default_qty: 2, role: "other" });
    const kept = plan.updates.map((u) => ({ ...u.row, id: u.id }));
    const next = { ...T12, items: [...kept, ...plan.inserts.map((r, i) => ({ ...r, id: "new" + i }))] as any };
    const unit = prod("U12", "Samsung 12K", { product_category: "Air Conditioning", btu_rating: 12000 });
    const got = planStandardInstall(unit, [next], [{ id: "kit12", name: "12K kit" }] as any, PRODUCTS as any);
    expect(got.lines.map((l) => [l.product.product_code, l.qty])).toEqual([["BRAC01", 1], ["TRUNK01", 3], ["ELB001", 4], ["CAT003", 2]]);
  });

  it("checks the lines before saving", () => {
    const lines = toEditLines(T12, PRODUCTS);
    expect(validateLines(lines)).toBeNull();
    expect(validateLines(lines.map((l) => (l.product_code === "ELB001" ? { ...l, qty: 0 } : l)))).toMatch(/more than 0/);
    expect(validateLines([...lines, { ...lines[1], id: null, key: "dup" }])).toMatch(/twice/);
    expect(validateLines([])).toMatch(/at least one/);
    expect(linesChanged(lines, lines)).toBe(false);
    expect(linesChanged(lines, lines.slice(1))).toBe(true);
  });

  it("labels and roles", () => {
    expect(sizeLabel(T12)).toBe("12K");
    expect(productName(PRODUCTS[1])).toBe("PVC Trunking 100 x 40 x 3mtr");
    expect(roleForProduct("BRAC05")).toBe("bracket");
    expect(roleForProduct("TRUNKCAP01")).toBe("trunking_endcap");
    expect(roleForProduct("DPIPE01")).toBe("drain_pipe");
  });
});
