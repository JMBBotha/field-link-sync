// ingest-fnb-alert — stores one FNB alert email and allocates a clear match at once.
// An alert the parser cannot read is kept on the review list. The same Gmail message id is stored once.
// Field Lynk cannot read Gmail. An outside scheduled check, twice a day, 7 days a week,
// including weekends, at 08:00 and 18:00 Africa/Johannesburg,
// would read alerts from inContact@fnb.co.za and POST them here with x-cron-key.
// Production scheduling stays unapplied until Johan says go.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ADMIN_ROLES, authCorsHeaders, requireCronOrUser } from "../_shared/auth.ts";
import { resolveFnbAlertReceivedAt } from "../_shared/fnbAlertDate.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...authCorsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: authCorsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const auth = await requireCronOrUser(req, ADMIN_ROLES);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const alerts = Array.isArray(body?.alerts) ? body.alerts : body ? [body] : [];
  if (!alerts.length) return json({ error: "No FNB alert in the request" }, 400);

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const results = [];
  for (const alert of alerts) {
    const alertKey = String(alert?.alert_key || alert?.id || "").trim();
    const subject = String(alert?.subject || "").trim();
    if (!alertKey || !subject) {
      results.push({ ok: false, reason: "alert_key and subject are required" });
      continue;
    }
    const receivedAt = resolveFnbAlertReceivedAt(alert);
    const { data, error } = await db.rpc("ingest_fnb_alert_email", {
      p_alert_key: alertKey,
      p_subject: subject,
      p_body: alert?.body ? String(alert.body) : "",
      p_received_at: receivedAt || new Date().toISOString(),
    });
    results.push(error ? { ok: false, reason: error.message } : data);
  }
  return json({ results });
});
