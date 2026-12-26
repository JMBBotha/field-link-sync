/**
 * Post-job Google review request copy, URL check, and duplicate guard.
 * One template for email, the copyable phone/SMS preview, and the auto-send helper.
 * No WhatsApp wording. No payment-gateway wording.
 */

export const REVIEW_REQUEST_DELAY_MS = 2 * 60 * 60 * 1000;

export const REVIEW_EMAIL_SUBJECT = (companyName: string) =>
  `Quick favour after today's aircon visit — ${companyName.trim() || "our team"}`;

export type ReviewRequestInput = {
  customerFirstName?: string | null;
  customerName?: string | null;
  companyName?: string | null;
  googleReviewUrl?: string | null;
};

export type ReviewContact = {
  email?: string | null;
  phone?: string | null;
};

const FORBIDDEN = [
  /whatsapp/i,
  /0800\s*232\s*665/,
  /\bt\/a\b/i,
  /payfast/i,
];

export function customerFirstName(first?: string | null, full?: string | null): string {
  const named = String(first || "").trim();
  if (named) return named.split(/\s+/)[0] || named;
  const fromFull = String(full || "").trim().split(/\s+/)[0] || "";
  return fromFull || "there";
}

export function isHttpsReviewUrl(value: unknown): boolean {
  const raw = String(value ?? "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !!u.hostname && !/\s/.test(raw);
  } catch {
    return false;
  }
}

export function normalizeReviewUrl(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return isHttpsReviewUrl(raw) ? raw : null;
}

export function reviewUrlError(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^https:\/\//i.test(raw)) return "Use an https:// Google review link.";
  if (!isHttpsReviewUrl(raw)) return "That does not look like a valid https:// link.";
  return null;
}

export function hasReviewContact(contact: ReviewContact | null | undefined): boolean {
  const email = String(contact?.email || "").trim();
  const phone = String(contact?.phone || "").replace(/[^\d]/g, "");
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.length >= 9;
}

export function alreadyRequested(reviewRequestedAt?: string | null): boolean {
  return !!reviewRequestedAt && Number.isFinite(new Date(reviewRequestedAt).getTime());
}

export function canOfferReviewRequest(opts: {
  status?: string | null;
  googleReviewUrl?: string | null;
  contact?: ReviewContact | null;
  reviewRequestedAt?: string | null;
}): boolean {
  const done = ["completed", "done", "invoiced"].includes(String(opts.status || "").toLowerCase());
  return done
    && isHttpsReviewUrl(opts.googleReviewUrl)
    && hasReviewContact(opts.contact)
    && !alreadyRequested(opts.reviewRequestedAt);
}

export function reviewRequestBody(input: ReviewRequestInput): string {
  const first = customerFirstName(input.customerFirstName, input.customerName);
  const company = String(input.companyName || "").trim() || "our team";
  const link = String(input.googleReviewUrl || "").trim();
  return [
    `Hi ${first},`,
    "",
    `Thanks for choosing ${company} today! How did everything go with our team?`,
    "",
    "If you're happy with the work, a quick 30-second Google review helps other homeowners find us:",
    link,
    "",
    "If anything wasn't 100%, just reply to this message and we'll sort it out straight away.",
    "",
    "Thanks again,",
    company,
  ].join("\n");
}

export function reviewRequestSubject(companyName?: string | null): string {
  return REVIEW_EMAIL_SUBJECT(String(companyName || "").trim() || "our team");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function reviewRequestHtml(input: ReviewRequestInput): string {
  const first = escapeHtml(customerFirstName(input.customerFirstName, input.customerName));
  const company = escapeHtml(String(input.companyName || "").trim() || "our team");
  const link = String(input.googleReviewUrl || "").trim();
  const safeLink = escapeHtml(link);
  const href = isHttpsReviewUrl(link) ? safeLink : "#";
  return [
    `<p>Hi ${first},</p>`,
    `<p>Thanks for choosing ${company} today! How did everything go with our team?</p>`,
    `<p>If you're happy with the work, a quick 30-second Google review helps other homeowners find us:<br><a href="${href}">${safeLink}</a></p>`,
    `<p>If anything wasn't 100%, just reply to this message and we'll sort it out straight away.</p>`,
    `<p>Thanks again,<br>${company}</p>`,
  ].join("");
}

export function reviewCopyHasForbiddenBrand(text: string): boolean {
  return FORBIDDEN.some((re) => re.test(text));
}

export function formatReviewRequestedAt(iso: string, timeZone = "Africa/Johannesburg"): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const date = d.toLocaleDateString("en-ZA", { timeZone, day: "numeric", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date}, ${time}`;
}

export function dueForAutoReview(opts: {
  autoEnabled?: boolean | null;
  googleReviewUrl?: string | null;
  status?: string | null;
  completedAt?: string | null;
  reviewRequestedAt?: string | null;
  email?: string | null;
  now?: Date;
}): boolean {
  if (!opts.autoEnabled) return false;
  if (!isHttpsReviewUrl(opts.googleReviewUrl)) return false;
  if (alreadyRequested(opts.reviewRequestedAt)) return false;
  if (!["completed", "done", "invoiced"].includes(String(opts.status || "").toLowerCase())) return false;
  if (!opts.completedAt) return false;
  const done = new Date(opts.completedAt).getTime();
  if (!Number.isFinite(done)) return false;
  const now = (opts.now ?? new Date()).getTime();
  if (now - done < REVIEW_REQUEST_DELAY_MS) return false;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(opts.email || "").trim());
}
