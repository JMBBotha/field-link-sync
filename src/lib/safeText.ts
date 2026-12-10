/** Text from clients, leads or staff goes through these before it lands in a map popup or a spreadsheet. */

/** Escapes text for use inside an HTML string (map popups use setHTML). */
export const escapeHtml = (text: unknown): string =>
  String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Stops a spreadsheet from running a cell as a formula: text that starts with
 * = + - @ (or a tab / carriage return) gets a leading apostrophe. Plain numbers
 * such as -12.5 are left alone.
 */
export const csvSafeText = (value: unknown): string => {
  const str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str) && !/^[+-]?\d+([.,]\d+)?$/.test(str)) return `'${str}`;
  return str;
};

/** One CSV cell: formula-safe and always quoted. */
export const csvCell = (value: unknown): string => `"${csvSafeText(value).replace(/"/g, '""')}"`;
