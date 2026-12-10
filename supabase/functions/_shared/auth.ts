import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const authCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const adminClient = () =>
  createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

const deny = (message: string, status: number) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...authCorsHeaders, "Content-Type": "application/json" },
  });

export type AuthResult =
  | { ok: true; userId: string | null; roles: string[] }
  | { ok: false; response: Response };

/**
 * Verifies the caller's JWT. When `roles` is provided the caller must hold at
 * least one of them in public.user_roles. Trusted server-to-server calls that
 * present the service-role key are allowed through.
 */
export async function requireUser(
  req: Request,
  roles?: string[],
): Promise<AuthResult> {
  const token = (req.headers.get("Authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();

  if (!token) return { ok: false, response: deny("Not authenticated", 401) };
  if (token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return { ok: true, userId: null, roles: [] };
  }

  const db = adminClient();
  const { data, error } = await db.auth.getUser(token);
  const userId = data?.user?.id;
  if (error || !userId) return { ok: false, response: deny("Not authenticated", 401) };

  const { data: roleRows } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  const userRoles = (roleRows ?? []).map((r: { role: string }) => r.role);

  if (roles?.length && !userRoles.some((r) => roles.includes(r))) {
    return { ok: false, response: deny("Insufficient permissions", 403) };
  }

  return { ok: true, userId, roles: userRoles };
}

/** Roles that count as staff. A freshly signed-up account with no role is not staff. */
export const STAFF_ROLES = ["admin", "dispatcher", "field_agent", "platform_super_admin", "platform_ops"];
/** Roles that may run catalogue / price-list tooling. */
export const OFFICE_ROLES = ["admin", "dispatcher", "platform_super_admin", "platform_ops"];
export const ADMIN_ROLES = ["admin", "platform_super_admin", "platform_ops"];
const PLATFORM_ROLES = ["platform_super_admin", "platform_ops"];

/**
 * True when the request carries the private key the database's scheduled jobs
 * send (public.app_webhook_config.cron_token, readable by the backend only).
 */
export async function isCronCall(req: Request): Promise<boolean> {
  const key = (req.headers.get("x-cron-key") ?? "").trim();
  if (!key) return false;
  const { data } = await adminClient()
    .from("app_webhook_config")
    .select("cron_token")
    .order("id")
    .limit(1)
    .maybeSingle();
  const expected = data?.cron_token ? String(data.cron_token) : "";
  return expected.length > 0 && key === expected;
}

/** For functions the scheduler runs: the scheduler's key, the service key, or a signed-in user holding one of `roles`. */
export async function requireCronOrUser(req: Request, roles: string[] = ADMIN_ROLES): Promise<AuthResult> {
  if (await isCronCall(req)) return { ok: true, userId: null, roles: [] };
  return requireUser(req, roles);
}

/**
 * Tenant wall for functions that use the service key: may this caller act on
 * rows of `companyId`? Server-to-server callers (userId null) and platform
 * roles pass; everyone else must belong to that company.
 */
export async function callerCanUseCompany(
  userId: string | null,
  companyId: string | null | undefined,
  roles?: string[],
): Promise<boolean> {
  if (!userId) return true;
  const db = adminClient();
  let list = roles;
  if (!list) {
    const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
    list = (data ?? []).map((r: { role: string }) => r.role);
  }
  if (list.some((r) => PLATFORM_ROLES.includes(r))) return true;
  if (!companyId) return false;
  const [{ data: prof }, { data: mem }] = await Promise.all([
    db.from("profiles").select("company_id").eq("id", userId).maybeSingle(),
    db.from("company_members").select("id").eq("user_id", userId).eq("company_id", companyId).limit(1).maybeSingle(),
  ]);
  return prof?.company_id === companyId || Boolean(mem?.id);
}

/** Text that is about to sit inside an AI prompt: one line, no markup or quoting characters, capped. */
export function promptSafe(value: unknown, max = 120): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[<>{}\[\]`"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Text that is about to sit inside a PostgREST or()/ilike filter: drops the characters that carry filter syntax. */
export function filterSafe(value: unknown, max = 120): string {
  return String(value ?? "")
    .replace(/[,()"\\%*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
