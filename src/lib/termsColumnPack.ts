/**
 * Pack terms into page columns that fill the left column, then the right.
 * A short section no longer sits beside a long one and leaves a hole.
 * Only the last page may end early, and there the two columns are balanced (not left full, right
 * short) so the closing sign-off block still fits under them instead of needing a page of its own.
 */

export interface PackedTermsPage {
  left: number[];
  right: number[];
  breakBefore: boolean;
}

/** Split point k (left = [0,k), right = [k,n)) that makes the taller column as short as possible. */
function balancedSplit(heights: number[]): { k: number; tallest: number } {
  const total = heights.reduce((a, h) => a + Math.max(1, h), 0);
  let best = { k: heights.length, tallest: total };
  let left = 0;
  for (let k = 1; k < heights.length; k++) {
    left += Math.max(1, heights[k - 1]);
    const tallest = Math.max(left, total - left);
    if (tallest <= best.tallest) best = { k, tallest };
  }
  return best;
}

/**
 * `closingReserve`: height the last page must leave free for the sign-off block that is pinned to the
 * bottom of the last page. The remaining sections are only balanced onto a page when they fit in what is left.
 */
export function packTermsColumns(heights: number[], firstHeight: number, pageHeight: number, closingReserve = 0): PackedTermsPage[] {
  const pages: PackedTermsPage[] = [];
  const pageH = Math.max(40, pageHeight);
  let i = 0;
  let first = true;
  while (i < heights.length) {
    const budget = Math.max(40, first ? firstHeight : pageH);
    const rest = heights.slice(i);
    const split = balancedSplit(rest);
    if (split.tallest <= Math.max(40, budget - closingReserve)) {
      const all = rest.map((_, j) => i + j);
      pages.push({ left: all.slice(0, split.k), right: all.slice(split.k), breakBefore: !first });
      break;
    }
    const left: number[] = [];
    const right: number[] = [];
    i = fillColumn(heights, i, budget, left);
    i = fillColumn(heights, i, budget, right);
    // Everything just fitted: only move the last section to a new page if the columns actually
    // leave no room for the sign-off. Otherwise re-balance so the sign-off sits under even columns.
    if (closingReserve > 0 && i >= heights.length && left.length + right.length > 1) {
      const colH = (idx: number[]) => idx.reduce((s, j) => s + Math.max(1, heights[j]), 0);
      if (Math.max(colH(left), colH(right)) > Math.max(40, budget - closingReserve)) {
        (right.length ? right : left).pop();
        i--;
      } else {
        const all = [...left, ...right];
        const even = balancedSplit(all.map((j) => heights[j]));
        left.splice(0, left.length, ...all.slice(0, even.k));
        right.splice(0, right.length, ...all.slice(even.k));
      }
    }
    if (!left.length && !right.length) {
      left.push(i);
      i++;
    }
    // The first frame stays with the "Terms and conditions" heading. A break on
    // both the heading and the frame made a nearly blank page between them.
    pages.push({ left, right, breakBefore: !first });
    first = false;
  }
  return pages;
}

function fillColumn(heights: number[], start: number, budget: number, into: number[]): number {
  let used = 0;
  let i = start;
  while (i < heights.length) {
    const h = Math.max(1, heights[i]);
    if (into.length > 0 && used + h > budget) break;
    into.push(i);
    used += h;
    i++;
  }
  return i;
}

/** Content height of one continuation page, in CSS pixels of an `captureWidthPx`-wide sheet. */
export function termsPageContentPx(captureWidthPx: number, headPx: number, footPx: number): number {
  const usableWidthMm = 200;
  const pxPerMm = Math.max(1, captureWidthPx) / usableWidthMm;
  const headMm = Math.max(0, headPx) / pxPerMm;
  const footMm = Math.max(0, footPx) / pxPerMm;
  const topReserve = headMm > 0 ? headMm + 3 : 0;
  const botReserve = footMm > 0 ? footMm + 3 : 0;
  const contTop = topReserve ? 6 : 0;
  const usableMm = 297 - 10 - topReserve - botReserve - contTop;
  // A few px for rounding. The packed page's own 16px padding is the quiet band the
  // cutter snaps into, so the columns can run down to just above the footer.
  return Math.max(200, Math.floor(usableMm * pxPerMm) - 8);
}

function outerHeight(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  return el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
}

/**
 * Rebuild the terms block into full pages of two filled columns. The on-screen
 * row pairs stay in the DOM and are hidden for the capture, then put back.
 */
export function reflowTermsForPdf(capture: HTMLElement, pagePx: number, closingReservePx = 0): () => void {
  const terms = capture.querySelector<HTMLElement>("[data-pdf-terms-page]");
  const source = terms?.querySelector<HTMLElement>("[data-terms-source]");
  if (!terms || !source || pagePx < 80) return () => {};
  const atoms = Array.from(source.querySelectorAll<HTMLElement>("[data-terms-atom]"));
  if (atoms.length < 2) return () => {};

  const heights = atoms.map(outerHeight);
  const heading = terms.querySelector<HTMLElement>("[data-terms-heading]");
  const headingH = heading ? outerHeight(heading) + 8 : 0;
  const captureTop = capture.getBoundingClientRect().top;
  const termsTop = terms.getBoundingClientRect().top - captureTop;
  const into = ((termsTop % pagePx) + pagePx) % pagePx;
  let remain = pagePx - into - headingH;
  // The terms follow straight on under the closing cards (no forced new page, Johan 5 Dec). Only when
  // not even the heading and the first section fit in what is left of the page do they start on the next.
  let breakFirst = false;
  const firstNeed = Math.min(...heights.slice(0, 2)) + 44;
  if (remain < firstNeed) {
    breakFirst = true;
    remain = pagePx - headingH;
  }
  // Matches .fl-terms-packed padding-bottom. Tall enough for the cutter's quiet-row
  // snap and the html2canvas baseline shift, short enough that the columns still
  // finish just above the footer.
  // Extra slack under the measured columns. html2canvas draws the last line a
  // little lower than offsetHeight, which used to leave a one-line widow page.
  const pad = 28;
  const packed = packTermsColumns(heights, Math.max(80, remain - pad), Math.max(80, pagePx - pad), closingReservePx);
  if (!packed.length) return () => {};

  const places = atoms.map((el) => ({ el, parent: el.parentElement, next: el.nextSibling, keep: el.hasAttribute("data-pdf-keep") }));
  const prevSource = source.style.display;
  const hadBreak = terms.hasAttribute("data-pdf-break-before");
  const frames: HTMLElement[] = [];

  source.style.display = "none";
  if (breakFirst) terms.setAttribute("data-pdf-break-before", "");
  for (const page of packed) {
    const frame = document.createElement("div");
    frame.setAttribute("data-terms-packed-page", "");
    frame.className = "fl-terms-packed";
    if (page.breakBefore) frame.setAttribute("data-pdf-break-before", "");
    for (const col of [page.left, page.right]) {
      const box = document.createElement("div");
      box.className = "fl-terms-col";
      for (const index of col) {
        const atom = atoms[index];
        // Side-by-side keeps make the page cutter jump to the top of the other column.
        atom.removeAttribute("data-pdf-keep");
        box.appendChild(atom);
      }
      frame.appendChild(box);
    }
    terms.appendChild(frame);
    frames.push(frame);
  }

  return () => {
    for (let i = places.length - 1; i >= 0; i--) {
      const place = places[i];
      if (place.keep) place.el.setAttribute("data-pdf-keep", "");
      if (place.parent) place.parent.insertBefore(place.el, place.next);
    }
    frames.forEach((frame) => frame.remove());
    source.style.display = prevSource;
    if (!hadBreak) terms.removeAttribute("data-pdf-break-before");
  };
}
