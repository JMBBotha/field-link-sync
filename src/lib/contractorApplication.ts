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

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function normalizeVolume(value: string): MonthlyVolume | null {
  const v = value.trim().replace("–", "-");
  return (MONTHLY_VOLUMES as readonly string[]).includes(v) ? (v as MonthlyVolume) : null;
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
  return null;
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
