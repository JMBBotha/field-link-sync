/** Super-Admin Console helpers. Server RPCs still enforce is_platform_owner(). */

export const PLATFORM_OWNER_EMAIL = "johan@0800becool.co.za";
export const REFUND_STUB_LABEL = "Refund (Billing not wired yet)";
export const REFUND_STUB_NOTE = "SaaS billing is not live yet. Refunds are not available.";

export type SuperAdminTab = "users" | "companies" | "applications" | "errors" | "features" | "audit";

export type SuperAdminUser = {
  user_id: string;
  name: string;
  email: string | null;
  role: string;
  company_id: string | null;
  company_name: string | null;
  signup_at: string | null;
  last_sign_in_at: string | null;
  plan_code: string | null;
  plan_status: string | null;
  company_status: string | null;
  account_status: "Active" | "Blocked" | string;
  banned?: boolean;
};

export type SuperAdminCompany = {
  company_id: string;
  name: string;
  status: string;
  plan_code: string | null;
  plan_status: string | null;
  mandy_enabled: boolean;
  is_master: boolean;
  created_at?: string | null;
  user_count?: number;
};

export type SuperAdminInspect = {
  company: {
    id: string;
    name: string;
    status: string;
    plan_code: string | null;
    plan_status: string | null;
    mandy_enabled: boolean;
    is_master: boolean;
  };
  team: { user_id: string; name: string; role: string }[];
  quotes: { id: string; quote_number: string | null; customer_name: string | null; status: string; total: number; created_at: string }[];
  invoices: { id: string; invoice_number: string; customer_name: string; status: string; grand_total: number; created_at: string }[];
  jobs: { id: string; title: string; status: string | null; scheduled_for: string | null; created_at: string | null }[];
  leads: { id: string; customer_name: string; lead_status: string; created_at: string | null }[];
  customers: { id: string; name: string; email: string | null; created_at: string }[];
};

export type SuperAdminFlag = {
  id: string;
  key: string;
  label: string;
  description: string;
  enabled: boolean;
  company_id: string | null;
  company_name: string | null;
  updated_at: string;
  mandy_enabled?: boolean | null;
};

export type SuperAdminErrorRow = {
  id: string;
  created_at: string;
  source: string;
  severity: string;
  message: string;
  context?: Record<string, unknown> | null;
  user_id: string | null;
  user_email: string | null;
  company_id: string | null;
  company_name: string | null;
  route: string | null;
  function_name: string | null;
};

export type SuperAdminAuditRow = {
  id: string;
  created_at: string;
  actor_id: string | null;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  target_label: string | null;
  before_json: unknown;
  after_json: unknown;
};

export type SuperAdminFixture = {
  users: SuperAdminUser[];
  companies: SuperAdminCompany[];
  flags: SuperAdminFlag[];
  errors: SuperAdminErrorRow[];
  audit: SuperAdminAuditRow[];
  inspect: Record<string, SuperAdminInspect>;
  applications?: import("@/lib/contractorApplication").ContractorApplicationRow[];
};

const SECRET_KEY = /(password|passwd|pwd|secret|token|authorization|bearer|api[_-]?key|refresh_token|access_token|card_number|cvv)/i;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]+/g;
const LONG_DIGITS = /\b\d{13,19}\b/g;

export function redactSecrets(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(SECRET_KEY, "[redacted-key]")
    .replace(JWT, "[redacted-jwt]")
    .replace(LONG_DIGITS, "[redacted-number]")
    .replace(/(password|passwd|pwd|secret|token|authorization|bearer)\s*[=:]\s*\S+/gi, "$1=[redacted]");
}

export function stripSecretContext(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SECRET_KEY.test(k)) continue;
    if (typeof v === "string") out[k] = redactSecrets(v);
    else if (v && typeof v === "object" && !Array.isArray(v)) out[k] = stripSecretContext(v);
    else out[k] = v;
  }
  return out;
}

export function formatWhen(iso: string | null | undefined, empty = "Never"): string {
  if (!iso) return empty;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return empty;
  return d.toLocaleString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  });
}

export function planLabel(code: string | null | undefined, status: string | null | undefined): string {
  const c = (code || "—").trim() || "—";
  const s = (status || "").trim();
  return s ? `${c} · ${s}` : c;
}

export function matchesQuery(hay: Array<string | null | undefined>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return hay.some((h) => (h || "").toLowerCase().includes(q));
}

export function filterUsers(users: SuperAdminUser[], query: string): SuperAdminUser[] {
  return users.filter((u) =>
    matchesQuery([u.name, u.email, u.role, u.company_name, u.plan_code, u.plan_status, u.account_status], query),
  );
}

export function filterCompanies(companies: SuperAdminCompany[], query: string): SuperAdminCompany[] {
  return companies.filter((c) =>
    matchesQuery([c.name, c.status, c.plan_code, c.plan_status], query),
  );
}

export function canBlockUser(opts: { actorId: string | null | undefined; targetId: string; targetEmail?: string | null }): boolean {
  if (!opts.actorId || opts.actorId === opts.targetId) return false;
  if ((opts.targetEmail || "").toLowerCase() === PLATFORM_OWNER_EMAIL) return false;
  return true;
}

export function summarizeJson(value: unknown): string {
  if (value == null) return "—";
  try {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text.length > 140 ? `${text.slice(0, 137)}…` : text;
  } catch {
    return "—";
  }
}

export const AUTH_ACTIONS = ["password_reset", "ban_user", "unban_user"] as const;
export type SuperAdminAuthAction = (typeof AUTH_ACTIONS)[number];

export function validateAuthAction(input: {
  action?: string;
  userId?: string;
  actorId?: string | null;
  targetEmail?: string | null;
}): { ok: true; action: SuperAdminAuthAction; userId: string } | { ok: false; error: string } {
  const action = input.action;
  if (!action || !AUTH_ACTIONS.includes(action as SuperAdminAuthAction)) {
    return { ok: false, error: "Unknown action" };
  }
  if (!input.userId) return { ok: false, error: "user_id is required" };
  if ((action === "ban_user" || action === "unban_user") && input.actorId && input.actorId === input.userId) {
    return { ok: false, error: "You cannot block or unblock your own account" };
  }
  if (action === "ban_user" && (input.targetEmail || "").toLowerCase() === PLATFORM_OWNER_EMAIL) {
    return { ok: false, error: "The platform owner account cannot be blocked" };
  }
  return { ok: true, action: action as SuperAdminAuthAction, userId: input.userId };
}

export function companyStatusAction(status: string): "active" | "on_hold" | "archived" | null {
  if (status === "active" || status === "on_hold" || status === "archived") return status;
  return null;
}
