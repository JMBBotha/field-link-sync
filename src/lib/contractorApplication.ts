/** Public /apply contractor applications. Submissions stay pending until Johan reviews them. */

export const MONTHLY_VOLUMES = ["1-10", "11-30", "31+"] as const;
export type MonthlyVolume = (typeof MONTHLY_VOLUMES)[number];

export const MONTHLY_VOLUME_LABELS: Record<MonthlyVolume, string> = {
  "1-10": "1–10",
  "11-30": "11–30",
  "31+": "31+",
};

export const BOTTLENECKS = ["Slow quoting", "Missed leads", "Chasing deposits", "Team scheduling"] as const;
export type Bottleneck = (typeof BOTTLENECKS)[number];

export const TEAM_COUNTS = ["1 team", "2–3 teams", "4–6 teams", "7+ teams"] as const;
export type TeamCount = (typeof TEAM_COUNTS)[number];

export const OWNER_INVOLVEMENTS = [
  "On the tools & quoting",
  "Quotes & manages, techs install",
  "Office / director only",
] as const;
export type OwnerInvolvement = (typeof OWNER_INVOLVEMENTS)[number];

export const YEARS_IN_BUSINESS = ["Under 1 yr", "1–3 yrs", "3–5 yrs", "5+ yrs"] as const;
export type YearsInBusiness = (typeof YEARS_IN_BUSINESS)[number];

export const WORK_FOCUSES = ["Residential splits", "Commercial & ducted", "Service & repairs", "Heat pumps"] as const;
export type WorkFocus = (typeof WORK_FOCUSES)[number];

export const QUOTING_SETUPS = [
  "Spreadsheets / PDF",
  "Manual / phone",
  "Accounting app (Xero / Sage)",
  "Another field app",
] as const;
export type QuotingSetup = (typeof QUOTING_SETUPS)[number];

export const SARACCA_STATUSES = ["Yes", "In progress", "No"] as const;
export type SaraccaStatus = (typeof SARACCA_STATUSES)[number];

export const APPLICATION_STATUSES = ["pending", "reviewed", "approved", "declined"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export type ContractorApplicationInput = {
  fullName: string;
  companyName: string;
  mobile: string;
  email: string;
  serviceAreas: string;
  monthlyVolume: string;
  bottleneck: string;
  teamCount: string;
  ownerInvolvement: string;
  yearsInBusiness: string;
  workFocus: string[];
  currentQuotingSetup: string;
  saraccaStatus: string;
  websiteOrFacebookUrl: string;
};

export type ContractorApplicationRow = {
  id: string;
  full_name: string;
  company_name: string;
  mobile: string;
  email: string;
  service_areas: string;
  monthly_volume: string;
  bottleneck: string;
  status: ApplicationStatus | string;
  created_at: string;
  reviewed_at?: string | null;
  team_count?: string | null;
  owner_involvement?: string | null;
  years_in_business?: string | null;
  work_focus?: string[] | null;
  current_quoting_setup?: string | null;
  saracca_status?: string | null;
  website_or_facebook_url?: string | null;
};

export type ContractorApplicationRpcArgs = {
  p_full_name: string;
  p_company_name: string;
  p_mobile: string;
  p_email: string;
  p_service_areas: string;
  p_monthly_volume: string;
  p_bottleneck: string;
  p_team_count: string;
  p_owner_involvement: string;
  p_years_in_business: string;
  p_work_focus: string[];
  p_current_quoting_setup: string;
  p_saracca_status: string;
  p_website_or_facebook_url: string | null;
};

export const APPLY_COPY = {
  eyebrow: "For South African HVAC & Aircon Contractors",
  headline: "Stop losing aircon quotes between the site visit and the deposit.",
  subheadline:
    "Field Lynk Sync turns every enquiry into a booked site visit, a fast phone quote from live supplier lists, and a deposit invoice the second your client taps Accept — while your clients, jobs, and quotes stay 100% private.",
  primaryCta: "Apply for Contractor Access",
  trustLine: "Vetted South African contractors only · Month to month · You keep full ownership of your client data.",
  mathsHeading: "What just 3 leaked quotes a month actually cost you",
  calcLabel: "How many aircon quotes do you send a month?",
  calcCta: "Plug the leak — Apply for Contractor Access",
  calcNote: "Example estimate based on 15% missed follow-up and R15,000 average install value.",
  formHeading: "Apply for Vetted Contractor Access",
  submit: "Submit Application for Review",
  receivedHeadline: "Application received — pending review.",
  receivedBody:
    "Thanks for applying. Because Field Lynk Sync is a vetted South African contractor network, every application is reviewed personally before access is opened. We'll reach out shortly once your review is complete.",
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file|blob|about|chrome|intent|mailto|ftp):/i;

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function normalizeVolume(value: string): MonthlyVolume | null {
  const v = value.trim().replace("–", "-");
  return (MONTHLY_VOLUMES as readonly string[]).includes(v) ? (v as MonthlyVolume) : null;
}

export function isAllowedValue<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

export function normalizeWorkFocus(values: readonly string[] | null | undefined): WorkFocus[] {
  const seen = new Set<WorkFocus>();
  for (const raw of values ?? []) {
    const value = raw.trim();
    if (isAllowedValue(value, WORK_FOCUSES)) seen.add(value);
  }
  return WORK_FOCUSES.filter((item) => seen.has(item));
}

export function toggleWorkFocus(current: readonly string[], value: string): WorkFocus[] {
  if (!isAllowedValue(value, WORK_FOCUSES)) return normalizeWorkFocus(current);
  const next = new Set(normalizeWorkFocus(current));
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return WORK_FOCUSES.filter((item) => next.has(item));
}

/** Accept a domain, http://, or https:// URL. Reject javascript: and any other scheme. */
export function normalizeWebsiteOrFacebookUrl(raw: string): { ok: true; url: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, url: null };
  if (trimmed.length > 300) return { ok: false, error: "Please enter a shorter website or Facebook page URL." };
  if (/[\s<>"'\\]/.test(trimmed) || UNSAFE_SCHEME_RE.test(trimmed)) {
    return { ok: false, error: "Please enter a valid website or Facebook page URL." };
  }

  let candidate = trimmed;
  if (SCHEME_RE.test(trimmed)) {
    if (!/^https?:\/\//i.test(trimmed)) {
      return { ok: false, error: "Please enter a valid website or Facebook page URL." };
    }
  } else {
    candidate = `https://${trimmed.replace(/^\/\//, "")}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Please enter a valid website or Facebook page URL." };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "Please enter a valid website or Facebook page URL." };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes(".") || host.startsWith(".") || host.endsWith(".")) {
      return { ok: false, error: "Please enter a valid website or Facebook page URL." };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: "Please enter a valid website or Facebook page URL." };
  }
}

/** Safe href for the admin card. Returns null unless the stored value is http(s). */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = normalizeWebsiteOrFacebookUrl(raw);
  return "url" in normalized ? normalized.url : null;
}

export function displayOrDash(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  return text || "—";
}

export function displayWorkFocus(values: string[] | null | undefined): string {
  const focus = normalizeWorkFocus(values);
  return focus.length ? focus.join(" · ") : "—";
}

export function validateContractorApplication(input: ContractorApplicationInput): string | null {
  if (input.fullName.trim().length < 2) return "Please enter your full name.";
  if (input.companyName.trim().length < 2) return "Please enter your company name.";
  const mobileDigits = digitsOnly(input.mobile);
  if (mobileDigits.length < 9 || mobileDigits.length > 15) return "Please enter a valid mobile number.";
  if (!EMAIL_RE.test(input.email.trim())) return "Please enter a valid email address.";
  if (input.serviceAreas.trim().length < 2) return "Please tell us which province or metro areas you service.";
  if (!normalizeVolume(input.monthlyVolume)) return "Please choose how many quotes or jobs you handle each month.";
  if (!(BOTTLENECKS as readonly string[]).includes(input.bottleneck)) return "Please choose your biggest bottleneck.";
  if (!isAllowedValue(input.teamCount, TEAM_COUNTS)) return "Please choose how many installation or service teams you have.";
  if (!isAllowedValue(input.ownerInvolvement, OWNER_INVOLVEMENTS)) return "Please choose how hands-on the owner is.";
  if (!isAllowedValue(input.yearsInBusiness, YEARS_IN_BUSINESS)) return "Please choose how many years you have been in the HVAC business.";
  if (normalizeWorkFocus(input.workFocus).length < 1) return "Please choose at least one main work focus.";
  if (!isAllowedValue(input.currentQuotingSetup, QUOTING_SETUPS)) return "Please choose your current quoting setup.";
  if (!isAllowedValue(input.saraccaStatus, SARACCA_STATUSES)) return "Please choose your SARACCA registration status.";
  const website = normalizeWebsiteOrFacebookUrl(input.websiteOrFacebookUrl);
  if ("error" in website) return website.error;
  return null;
}

export function contractorApplicationRpcArgs(input: ContractorApplicationInput): ContractorApplicationRpcArgs {
  const volume = normalizeVolume(input.monthlyVolume);
  const website = normalizeWebsiteOrFacebookUrl(input.websiteOrFacebookUrl);
  return {
    p_full_name: input.fullName.trim(),
    p_company_name: input.companyName.trim(),
    p_mobile: input.mobile.trim(),
    p_email: input.email.trim(),
    p_service_areas: input.serviceAreas.trim(),
    p_monthly_volume: volume ?? input.monthlyVolume,
    p_bottleneck: input.bottleneck,
    p_team_count: input.teamCount,
    p_owner_involvement: input.ownerInvolvement,
    p_years_in_business: input.yearsInBusiness,
    p_work_focus: normalizeWorkFocus(input.workFocus),
    p_current_quoting_setup: input.currentQuotingSetup,
    p_saracca_status: input.saraccaStatus,
    p_website_or_facebook_url: "url" in website ? website.url : null,
  };
}

export function volumeLabel(value: string): string {
  const key = normalizeVolume(value);
  return key ? MONTHLY_VOLUME_LABELS[key] : value;
}

export const QUOTE_CALC_MIN = 5;
export const QUOTE_CALC_MAX = 150;
export const QUOTE_CALC_DEFAULT = 20;
export const QUOTE_CALC_LEAK_RATE = 0.15;
export const QUOTE_CALC_JOB_VALUE = 15000;

export function clampQuoteCount(value: number): number {
  if (!Number.isFinite(value)) return QUOTE_CALC_DEFAULT;
  return Math.min(QUOTE_CALC_MAX, Math.max(QUOTE_CALC_MIN, Math.round(value)));
}

export function leakedInstallMaths(quotes: number): {
  quotes: number;
  leakedJobs: number;
  monthlyRand: number;
  yearlyRand: number;
} {
  const q = clampQuoteCount(quotes);
  const leakedJobs = Math.max(1, Math.round(q * QUOTE_CALC_LEAK_RATE));
  const monthlyRand = leakedJobs * QUOTE_CALC_JOB_VALUE;
  return { quotes: q, leakedJobs, monthlyRand, yearlyRand: monthlyRand * 12 };
}

export function formatRand(amount: number): string {
  return `R${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}
