/**
 * Pure pixel rules that turn a product photo into a transparent cut-out (no imports, no Deno APIs, so vitest can run it).
 *
 * Works on photos shot on one plain colour (white or light grey studio shots, the normal case for manufacturer and
 * dealer product pages). It never redraws or recolours the product: it only makes the connected outside background
 * transparent, softens the edge, trims to the product and pads evenly.
 * When the background is not one plain colour it refuses (ok:false) instead of guessing, so no photo with a visible
 * background is ever approved.
 */

export type CutoutResult =
  | { ok: true; rgba: Uint8ClampedArray; width: number; height: number; method: "already_transparent" | "background_removed"; removedFraction: number }
  | { ok: false; reason: "background_not_plain" | "cutout_implausible" | "nothing_left" | "bad_input" };

const TOL_FLOOD = 6; // max per-channel distance from the background colour for the safe outside fill (JPEG noise only)
const TOL_GROW = 40; // the fill may then eat a few pixels of soft edge or shadow that are at most this far from the background
const BORDER_TOL = 10; // border pixels this close to the background colour count as plain
const BORDER_UNIFORM_MIN = 0.9; // share of border pixels that must be plain
const PAD_FRACTION = 0.06; // even padding around the product, as a share of its longest side

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function borderIndexes(w: number, h: number): number[] {
  const out: number[] = [];
  for (let x = 0; x < w; x++) { out.push(x, (h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { out.push(y * w, y * w + w - 1); }
  return out;
}

/** Crops to the product (alpha above 8) and pads evenly with transparent pixels. */
export function trimAndPad(rgba: Uint8ClampedArray, w: number, h: number): { rgba: Uint8ClampedArray; width: number; height: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const pad = Math.max(4, Math.round(Math.max(bw, bh) * PAD_FRACTION));
  const ow = bw + pad * 2, oh = bh + pad * 2;
  const out = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < bh; y++) {
    const src = ((y0 + y) * w + x0) * 4;
    out.set(rgba.subarray(src, src + bw * 4), ((y + pad) * ow + pad) * 4);
  }
  return { rgba: out, width: ow, height: oh };
}

export function cutoutRgba(input: Uint8ClampedArray | Uint8Array, w: number, h: number): CutoutResult {
  if (!w || !h || w < 40 || h < 40 || input.length !== w * h * 4) return { ok: false, reason: "bad_input" };
  const px = new Uint8ClampedArray(input);
  const border = borderIndexes(w, h);

  // 1. Already a cut-out (manufacturer PNGs): the border is transparent.
  const clear = border.filter((i) => px[i * 4 + 3] <= 8).length;
  if (clear / border.length >= 0.9) {
    const t = trimAndPad(px, w, h);
    if (!t) return { ok: false, reason: "nothing_left" };
    return { ok: true, rgba: t.rgba, width: t.width, height: t.height, method: "already_transparent", removedFraction: 1 };
  }

  // 2. One plain background colour around the edge.
  const r = median(border.map((i) => px[i * 4])), g = median(border.map((i) => px[i * 4 + 1])), b = median(border.map((i) => px[i * 4 + 2]));
  const dist = (i: number) => Math.max(Math.abs(px[i * 4] - r), Math.abs(px[i * 4 + 1] - g), Math.abs(px[i * 4 + 2] - b));
  const plain = border.filter((i) => dist(i) <= BORDER_TOL).length / border.length;
  if (plain < BORDER_UNIFORM_MIN) return { ok: false, reason: "background_not_plain" };

  // 3. Safe fill: only pixels that match the background almost exactly, connected to the border. A tight limit means a
  //    white product on a white page cannot "leak" through a light outline into its own body.
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const i of border) if (dist(i) <= TOL_FLOOD && !bg[i]) { bg[i] = 1; stack.push(i); }
  const edgePixels: number[] = [];
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    if (x > 0 && !bg[i - 1] && dist(i - 1) <= TOL_FLOOD) { bg[i - 1] = 1; stack.push(i - 1); }
    if (x < w - 1 && !bg[i + 1] && dist(i + 1) <= TOL_FLOOD) { bg[i + 1] = 1; stack.push(i + 1); }
    if (y > 0 && !bg[i - w] && dist(i - w) <= TOL_FLOOD) { bg[i - w] = 1; stack.push(i - w); }
    if (y < h - 1 && !bg[i + w] && dist(i + w) <= TOL_FLOOD) { bg[i + w] = 1; stack.push(i + w); }
    edgePixels.push(i);
  }
  // 4. A few steps of growth into the soft fringe (anti-aliasing, faint shadow). Few steps, so it cannot run into the product.
  const steps = Math.max(3, Math.round(Math.max(w, h) * 0.008));
  let frontier = edgePixels;
  for (let s = 0; s < steps && frontier.length; s++) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!bg[j] && dist(j) <= TOL_GROW) { bg[j] = 1; next.push(j); }
        }
      }
    }
    frontier = next;
  }
  let removed = 0;
  for (let i = 0; i < bg.length; i++) if (bg[i]) removed++;
  const removedFraction = removed / bg.length;
  if (removedFraction < 0.1 || removedFraction > 0.97) return { ok: false, reason: "cutout_implausible" };

  // 5. Clear the background and feather the product's own outer edge slightly.
  for (let i = 0; i < bg.length; i++) {
    const o = i * 4;
    if (bg[i]) { px[o + 3] = 0; continue; }
    const x = i % w, y = (i - x) / w;
    let edge = false;
    for (let dy = -1; dy <= 1 && !edge; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && bg[ny * w + nx]) { edge = true; break; }
      }
    }
    if (edge) px[o + 3] = Math.round(255 * (0.45 + 0.55 * Math.min(1, Math.max(0, (dist(i) - 6) / 34))));
  }

  const t = trimAndPad(px, w, h);
  if (!t) return { ok: false, reason: "nothing_left" };
  return { ok: true, rgba: t.rgba, width: t.width, height: t.height, method: "background_removed", removedFraction };
}

/** True when nothing but transparent pixels touch the image border (no visible background left). */
export function borderIsClear(rgba: Uint8ClampedArray, w: number, h: number): boolean {
  return borderIndexes(w, h).every((i) => rgba[i * 4 + 3] <= 8);
}
