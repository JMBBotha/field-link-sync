/**
 * Page-break helpers for the captured-DOM PDF pipeline.
 *
 * The document is captured as one tall canvas and split into A4 pages. Cutting at a fixed
 * page height slices text lines in half, so instead we move each cut up to the nearest
 * "quiet" pixel row: a row whose pixels are all (nearly) the same colour, i.e. the gap
 * between lines/blocks. Works for white gaps and for gaps inside tinted panels.
 */

/** True if every pixel in the row is within `tolerance` of the row's first pixel. */
export function isUniformRow(data: Uint8ClampedArray, width: number, y: number, tolerance = 10, step = 2): boolean {
  const base = y * width * 4;
  const r0 = data[base], g0 = data[base + 1], b0 = data[base + 2];
  for (let x = 0; x < width; x += step) {
    const i = base + x * 4;
    if (
      Math.abs(data[i] - r0) > tolerance ||
      Math.abs(data[i + 1] - g0) > tolerance ||
      Math.abs(data[i + 2] - b0) > tolerance
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Computes page cut positions (canvas pixel rows) for a canvas of `height` rows split into
 * pages of at most `pageRows` rows. Each cut is pulled up to the lowest quiet row within
 * `maxLookback` rows of the ideal cut (preferring the middle of a run of quiet rows); if none
 * is found (e.g. a huge image), it falls back to a hard cut so pagination always progresses.
 */
/**
 * Boxes that share a group become one range, so a page cut cannot fall between them.
 * Used to keep the last quote line with the totals and the payment boxes.
 * Ungrouped keeps stay as they are (terms points must not be glued together).
 */
export function unionKeepRanges(boxes: { top: number; bottom: number; group?: string | null }[]): [number, number][] {
  const singles: [number, number][] = [];
  const groups = new Map<string, [number, number]>();
  for (const box of boxes) {
    const top = Math.min(box.top, box.bottom);
    const bottom = Math.max(box.top, box.bottom);
    const group = box.group || null;
    if (!group) {
      singles.push([top, bottom]);
      continue;
    }
    const cur = groups.get(group);
    groups.set(group, cur ? [Math.min(cur[0], top), Math.max(cur[1], bottom)] : [top, bottom]);
  }
  return [...singles, ...groups.values()];
}

export function computePageCuts(
  isQuiet: (y: number) => boolean,
  height: number,
  pageRows: number,
  maxLookback = Math.floor(pageRows * 0.35),
  forced: number[] = [],
  /** Minimum run of quiet rows to cut in (faint text rows can look "quiet" one at a time). */
  minRun = 1,
  /** Row ranges [top, bottom] that must not be split (data-pdf-keep, e.g. the totals table). */
  keep: [number, number][] = [],
  /** A forced break is skipped when the page it would end is less than this share full (no half-empty pages). */
  minForcedFill = 0.15,
): number[] {
  const cuts: number[] = [];
  let start = 0;
  // Forced breaks (elements marked data-pdf-break-before) always start a new page.
  const must = [...new Set(forced.map((f) => Math.round(f)))].filter((f) => f > 0 && f < height).sort((a, b) => a - b);
  while (height - start > pageRows || must.some((f) => f > start)) {
    if (height - start <= pageRows && !must.some((f) => f > start)) break;
    let next = must.find((f) => f > start);
    // A forced break that would end a page that is barely used leaves a near-empty page: skip it.
    if (next !== undefined && cuts.length > 0 && next - start < pageRows * minForcedFill) {
      must.splice(must.indexOf(next), 1);
      next = must.find((f) => f > start);
    }
    if (next !== undefined && next <= start + pageRows) {
      // Snap up to the nearest quiet run so a slight capture drift never cuts a text line.
      let cut = next;
      for (let y = next, run = 0; y > Math.max(start + 1, next - 60); y--) {
        run = isQuiet(y) ? run + 1 : 0;
        if (run >= Math.max(minRun, 8)) { cut = y + Math.floor(run / 2); break; }
      }
      if (keep.some(([a, b]) => a < cut && cut < b)) cut = next;
      cuts.push(cut);
      start = cut;
      continue;
    }
    if (height - start <= pageRows) break;
    const ideal = start + pageRows;
    let cut = ideal;
    const floor = Math.max(start + 1, ideal - maxLookback);
    for (let y = ideal; y >= floor; y--) {
      if (isQuiet(y)) {
        // Walk up through the quiet run and cut in its middle for a little breathing room.
        let top = y;
        while (top - 1 >= floor && isQuiet(top - 1)) top--;
        if (y - top + 1 < minRun && top > floor) { y = top; continue; }
        cut = Math.floor((top + y + 1) / 2);
        if (cut <= start) cut = y;
        break;
      }
    }
    // Never cut inside a keep block. Blocks may sit side by side (two-column terms, one keep per point),
    // so move up until the cut is inside none of them, then snap to a quiet run so no line is sliced.
    for (let guard = 0; guard < 50; guard++) {
      const inside = keep.filter(([a, b]) => a < cut && cut < b && a - start > pageRows * 0.2);
      if (!inside.length) break;
      // Right at the top of the block: html2canvas draws text a few px below its DOM box, so the line above
      // bleeds into the gap and a cut in the middle of the gap could clip it.
      cut = Math.max(start + 1, Math.min(...inside.map(([a]) => a)) - 1);
    }
    cuts.push(cut);
    start = cut;
  }
  cuts.push(height);
  return cuts;
}
