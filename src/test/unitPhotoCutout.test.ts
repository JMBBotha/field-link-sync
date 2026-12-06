import { describe, expect, it } from "vitest";
import { borderIsClear, cutoutRgba, trimAndPad } from "../../supabase/functions/_shared/unitPhotoCutoutCore";

/** Builds a w x h RGBA image filled with `bg`, then paints rectangles on it. */
function make(w: number, h: number, bg: [number, number, number, number], paint: (set: (x: number, y: number, c: [number, number, number, number]) => void) => void) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set(bg, i * 4);
  paint((x, y, c) => px.set(c, (y * w + x) * 4));
  return px;
}
const rect = (set: (x: number, y: number, c: [number, number, number, number]) => void, x0: number, y0: number, x1: number, y1: number, c: [number, number, number, number]) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c);
};
const alphaAt = (px: Uint8ClampedArray, w: number, x: number, y: number) => px[(y * w + x) * 4 + 3];

describe("photo cut-out", () => {
  it("makes a plain white background transparent, trims to the product and pads evenly", () => {
    const w = 200, h = 120;
    const px = make(w, h, [255, 255, 255, 255], (set) => rect(set, 40, 30, 160, 90, [40, 90, 200, 255]));
    const r = cutoutRgba(px, w, h);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.method).toBe("background_removed");
    // product 120 x 60, padding 6% of 120 = 7 on every side
    expect(r.width).toBe(120 + 14);
    expect(r.height).toBe(60 + 14);
    expect(borderIsClear(r.rgba, r.width, r.height)).toBe(true);
    expect(alphaAt(r.rgba, r.width, r.width / 2, r.height / 2)).toBe(255);
    // even padding: the product starts the same distance from the left and the top edge as from the right and the bottom edge
    const solid = (x: number, y: number) => alphaAt(r.rgba, r.width, x, y) > 8;
    let left = 0; while (!solid(left, r.height / 2)) left++;
    let right = 0; while (!solid(r.width - 1 - right, r.height / 2)) right++;
    let top = 0; while (!solid(r.width / 2, top)) top++;
    let bottom = 0; while (!solid(r.width / 2, r.height - 1 - bottom)) bottom++;
    expect(new Set([left, right, top, bottom]).size).toBe(1);
  });

  it("keeps a white product that sits on a white page (it cannot leak through a light outline into its body)", () => {
    const w = 200, h = 140;
    const px = make(w, h, [255, 255, 255, 255], (set) => {
      rect(set, 30, 30, 170, 110, [232, 232, 232, 255]); // light outline
      rect(set, 33, 33, 167, 107, [252, 252, 252, 255]); // near-white body
      for (let x = 60; x < 64; x++) set(x, 31, [255, 255, 255, 255]); // a gap in the outline
    });
    const r = cutoutRgba(px, w, h);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // body is still there
    expect(alphaAt(r.rgba, r.width, r.width / 2, r.height / 2)).toBeGreaterThan(200);
  });

  it("leaves an already transparent cut-out alone apart from trimming and padding", () => {
    const w = 160, h = 100;
    const px = make(w, h, [0, 0, 0, 0], (set) => rect(set, 20, 20, 140, 80, [200, 200, 200, 255]));
    const r = cutoutRgba(px, w, h);
    expect(r.ok && r.method).toBe("already_transparent");
    if (r.ok) expect(borderIsClear(r.rgba, r.width, r.height)).toBe(true);
  });

  it("refuses a photo whose background is not one plain colour, instead of guessing", () => {
    const w = 160, h = 100;
    const px = make(w, h, [255, 255, 255, 255], (set) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, [(x * 7) % 256, (y * 11) % 256, ((x + y) * 5) % 256, 255]);
    });
    const r = cutoutRgba(px, w, h);
    expect(r).toEqual({ ok: false, reason: "background_not_plain" });
  });

  it("refuses an image that is all background, or too small", () => {
    expect(cutoutRgba(make(100, 100, [255, 255, 255, 255], () => {}), 100, 100).ok).toBe(false);
    expect(cutoutRgba(new Uint8ClampedArray(10 * 10 * 4), 10, 10)).toEqual({ ok: false, reason: "bad_input" });
  });

  it("trimAndPad returns null when nothing is visible", () => {
    expect(trimAndPad(new Uint8ClampedArray(50 * 50 * 4), 50, 50)).toBeNull();
  });
});
