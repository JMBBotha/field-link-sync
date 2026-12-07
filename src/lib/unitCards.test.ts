import { describe, it, expect } from "vitest";
import { buildUnitCards, missingModelKeys, normalizeModelCode, primaryModelCode, baseModelCode, mediaForModelKey, unitLineModelKey, specChips } from "./unitCards";

const ar70 = { item_name: "AR70 WindFree 12000 BTU", item_type: "product", product_code: "AR70F12C1FW/FA", btu_rating: 12000, category: "Air Conditioners", brand: "Samsung", quantity: 1, area_name: "Main bedroom" };

describe("unit cards", () => {
  it("normalises like the DB", () => {
    expect(normalizeModelCode(" ar70f12c1fw/fa ")).toBe("AR70F12C1FW/FA");
    expect(normalizeModelCode("FFA60A9 (X2)-DUP2")).toBe("FFA60A9(X2)");
    expect(primaryModelCode("FFA25A9 (X2) + FFA60A9-DUP3")).toBe("FFA25A9");
  });
  it("resolves a phase suffix and a combo code to the first unit", () => {
    expect(primaryModelCode("R32-MICAS-48 (1PH) + CST-R32-MICOND-48-Q + BZE-T-MBQ4-04")).toBe("R32-MICAS-48");
    expect(primaryModelCode("MCI-36-FS(3PH)")).toBe("MCI-36-FS");
    expect(primaryModelCode("R32-MIDCT-48(1PH) + CST-R32-MICOND-48-Q")).toBe("R32-MIDCT-48");
    expect(primaryModelCode("[AR70F12C1FW/FA]")).toBe("AR70F12C1FW/FA");
    expect(unitLineModelKey({
      item_name: "Midea 48K INV Under Ceiling",
      item_type: "product",
      product_code: "R32-MICAS-48 (1PH) + CST-R32-MICOND-48-Q + BZE-T-MBQ4-04",
      btu_rating: 48000,
      category: "Air Conditioners",
    })).toBe("R32-MICAS-48");
  });
  it("resolves the other cassette phase notes to the plain catalogue key", () => {
    for (const [code, key] of [
      ["R32-MIUCL-36-Q (1PH)", "R32-MIUCL-36-Q"],
      ["R32-MIUCL-48 (3Ph)", "R32-MIUCL-48"],
      ["R32-MICAS-36 (3PH)", "R32-MICAS-36"],
    ] as const) {
      expect(primaryModelCode(code)).toBe(key);
      expect(unitLineModelKey({
        item_name: "Midea cassette",
        item_type: "product",
        product_code: code,
        category: "Air Conditioners",
        btu_rating: 36000,
      })).toBe(key);
    }
  });
  it("gives AC units a key and never fans, materials or labour", () => {
    expect(unitLineModelKey(ar70)).toBe("AR70F12C1FW/FA");
    expect(unitLineModelKey({ item_name: "Labour: 2 hours at R680/hour", item_type: "labour", quantity: 2 })).toBeNull();
    expect(unitLineModelKey({ item_name: "Bathroom extraction system: 1 x TD100 silent fan", item_type: "service" })).toBeNull();
    expect(unitLineModelKey({ item_name: "100mm spiral ducting", item_type: "material", product_code: "DUCT100" })).toBeNull();
    expect(unitLineModelKey({ item_name: "Wireless remote controller BRC4C65", item_type: "product", product_code: "BRC4C65" })).toBeNull();
  });
  it("dedupes per model across rooms and sums qty", () => {
    const cards = buildUnitCards([ar70, { ...ar70, area_name: "Bedroom 2", quantity: 2 }, { ...ar70, area_name: "Main bedroom" }], new Map());
    expect(cards).toHaveLength(1);
    expect(cards[0].quantity).toBe(4);
    expect(cards[0].rooms).toEqual(["Main bedroom", "Bedroom 2"]);
    expect(cards[0].media).toBeNull();
  });
  it("uses approved media only; drafts fall back", () => {
    const m = { model_key: "AR70F12C1FW/FA", model_code: "AR70F12C1FW/FA", display_name: "Samsung AR70", status: "draft" as const };
    expect(buildUnitCards([ar70], { "AR70F12C1FW/FA": m })[0].media).toBeNull();
    expect(buildUnitCards([ar70], { "AR70F12C1FW/FA": { ...m, status: "approved" } })[0].media?.display_name).toBe("Samsung AR70");
  });
  it("lists missing keys once", () => {
    expect(missingModelKeys([ar70, ar70], [])).toEqual(["AR70F12C1FW/FA"]);
    expect(missingModelKeys([ar70], ["AR70F12C1FW/FA"])).toEqual([]);
  });
  it("builds spec chips and a catalogue fallback", () => {
    expect(specChips({ cool_kw: 3.5, heat_kw: 3.8, eer: 3.21, cop: 3.41, noise_in_db: "38/22", refrigerant: "R32", wifi: true })).toEqual(["3.5 kW cool", "3.8 kW heat", "EER 3.21 · COP 3.41", "38/22 dBA indoor", "R32", "Wi-Fi"]);
    expect(specChips(null, { btu: 9000, refrigerant: "R410A" })).toEqual(["9,000 BTU/h", "R410A"]);
  });
});

describe("base model code and photo lookup", () => {
  it("strips a region suffix and keeps the quoted code otherwise", () => {
    expect(baseModelCode("ac052tnxdkg/eu")).toBe("AC052TNXDKG");
    expect(baseModelCode("AC160BECEH/AF")).toBe("AC160BECEH");
    expect(baseModelCode("AR70F12C1FW/FA")).toBe("AR70F12C1FW");
    expect(baseModelCode("FCMI-12")).toBe("FCMI-12");
  });
  it("finds a photo stored under a different region suffix", () => {
    const media = { "AC052TNXDKG/EU": { model_key: "AC052TNXDKG/EU", model_code: "AC052TNXDKG/EU", display_name: "AC052", image_url: "/p.png", image_status: "ready" as const, status: "approved" as const } };
    expect(mediaForModelKey("AC052TNXDKG", media)?.image_url).toBe("/p.png");
    expect(mediaForModelKey("AC052TNXDKG/EU", media)?.image_url).toBe("/p.png");
  });
  it("puts a custom line with a photo on the brochure", () => {
    const line = { id: "fa1", item_name: "Fresh Air Supply FA-1A", source: "custom", item_type: "product", unit_price: 100, quantity: 1, image_url: "/fan.png", area_name: "Fresh air systems" };
    const cards = buildUnitCards([line as any], new Map());
    expect(cards).toHaveLength(1);
    expect(cards[0].media?.image_url).toBe("/fan.png");
    expect(cards[0].name).toMatch(/FA-1A/);
  });
});
