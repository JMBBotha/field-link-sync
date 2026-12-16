/**
 * One Rand format for figures on screen: "R 12 500" (whole rand, space-grouped, no cents).
 * Design pass 16 Dec 2026: Home used "R1 500,00", "R 800,00" and "R12 500" side by side.
 * Invoices, quotes and PDFs that need cents keep formatRand / formatZAR.
 */
export function formatRandWhole(value: number | string | null | undefined): string {
  const n = Math.round(Number(value) || 0);
  const sign = n < 0 ? "-" : "";
  const body = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}R ${body}`;
}
