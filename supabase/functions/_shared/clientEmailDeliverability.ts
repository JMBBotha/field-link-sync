/**
 * Client email deliverability clean-up (29 Dec 2026).
 * Xneelo's spam filter scored a Field Lynk test invoice 8.1 (threshold 5). The content causes were:
 * an em dash in the subject (UTF-8 encoded headers, 2.5 points), a font-size:0 divider, and a wa.me link.
 * Every client email passes through here just before it is handed to Resend, so the database-built
 * invoice, final invoice and reminder HTML is cleaned too, without a database change.
 * No imports: runs in Deno edge functions and in Vitest.
 */

/** Subject as plain ASCII, so mail headers need no UTF-8 encoding. */
export function asciiEmailSubject(subject: unknown): string {
  let s = String(subject ?? "");
  s = s.replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-");
  s = s.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ");
  s = s.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"');
  s = s.replace(/\u2026/g, "...").replace(/\u2022/g, "-");
  s = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/[^\x20-\x7E]/g, "");
  return s.replace(/ {2,}/g, " ").trim();
}

/** Remove the font-size:0 divider trick: keep the coloured bar, give it a real font size. */
function fixZeroFont(html: string): string {
  return html
    .replace(/font-size\s*:\s*0(?:px|pt|em|rem)?\s*(?=[;"])/gi, "font-size:6px")
    .replace(/line-height\s*:\s*0(?:px|pt|em|rem)?\s*(?=[;"])/gi, "line-height:6px");
}

const WA_ANCHOR = String.raw`<a\b[^>]*href\s*=\s*["']?\s*https?:\/\/(?:www\.|api\.)?(?:wa\.me|whatsapp\.com)[^>]*>[\s\S]*?<\/a>`;
const SP = String.raw`(?:\s|&nbsp;|\u00a0)*`;

/** Remove wa.me links and the WhatsApp wording around them from client emails. */
function removeWhatsApp(html: string): string {
  let h = html;
  h = h.replace(new RegExp(SP + String.raw`\|` + SP + String.raw`WhatsApp(?:\/Cell)?\s*:?\s*` + WA_ANCHOR, "gi"), "");
  h = h.replace(new RegExp(String.raw`WhatsApp(?:\/Cell)?\s*:?\s*` + WA_ANCHOR + SP + String.raw`\|` + SP, "gi"), "");
  h = h.replace(new RegExp(WA_ANCHOR, "gi"), "");
  h = h.replace(/https?:\/\/(?:www\.|api\.)?(?:wa\.me|whatsapp\.com)\/[^\s"'<>]*/gi, "");
  h = h.replace(/WhatsApp(?:\/Cell)?\s*:?\s*/gi, "");
  return h;
}

/** "See attached details" with no PDF attached -> point to the online invoice link. */
function fixAttachedWording(html: string): string {
  if (!/See attached details/i.test(html)) return html;
  const hasInvoiceButton = /View (?:&amp;|&) [Pp]ay [Yy]our [Ii]nvoice/i.test(html);
  const replacement = hasInvoiceButton
    ? 'The full details are on your online invoice. Use the "View &amp; Pay Your Invoice" link below.'
    : /Your account<\/a>/i.test(html)
      ? 'The full details are on your online invoice. Open "Your account" below to see it.'
      : "The full details are on your online invoice, available from your account link.";
  return html.replace(/See attached details/gi, replacement);
}

export function cleanClientEmailHtml(html: string): string;
export function cleanClientEmailHtml(html: unknown): unknown;
export function cleanClientEmailHtml(html: unknown): unknown {
  if (typeof html !== "string") return html;
  let h = html;
  h = fixZeroFont(h);
  h = removeWhatsApp(h);
  h = fixAttachedWording(h);
  return h;
}

/** Plain-text part: same WhatsApp removal and attached-details wording. */
export function cleanClientEmailText(text: string): string;
export function cleanClientEmailText(text: unknown): unknown;
export function cleanClientEmailText(text: unknown): unknown {
  if (typeof text !== "string") return text;
  let t = text;
  t = t.replace(/\s*\|\s*WhatsApp(?:\/Cell)?\s*:?\s*[^\n|]*/gi, "");
  t = t.replace(/WhatsApp(?:\/Cell)?\s*:?\s*[^\n|]*?\s*\|\s*/gi, "");
  t = t.replace(/https?:\/\/(?:www\.|api\.)?(?:wa\.me|whatsapp\.com)\/[^\s]*/gi, "");
  t = t.replace(/WhatsApp(?:\/Cell)?\s*:?\s*/gi, "");
  t = t.replace(/See attached details/gi, "The full details are on your online invoice.");
  return t;
}

/** Return a copy of a Resend payload with subject, html and text cleaned. */
export function cleanClientEmailPayload<T extends Record<string, unknown>>(payload: T): T {
  const out: Record<string, unknown> = { ...payload };
  if (typeof out.subject === "string") out.subject = asciiEmailSubject(out.subject);
  if (typeof out.html === "string") out.html = cleanClientEmailHtml(out.html);
  if (typeof out.text === "string") out.text = cleanClientEmailText(out.text);
  return out as T;
}
