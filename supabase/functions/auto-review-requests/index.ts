/**
 * Auto-send Google review requests 2 hours after a job is marked Completed.
 * Runs only for companies with auto_review_request_enabled = true (default OFF).
 * Duplicate guard: send_job_review_request_auto stamps jobs.review_requested_at first.
 *
 * Go-live (do not run from the preview PR):
 * 1. Apply supabase/migrations/20261226190000_post_job_google_review.sql
 * 2. Deploy this function
 * 3. Schedule the cron in supabase/manual/20261226190000_auto_review_requests_cron.sql
 *
 * Auth: pg_cron sends app_webhook_config.cron_token as x-cron-key, or an admin JWT.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireCronOrUser, authCorsHeaders } from "../_shared/auth.ts";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...authCorsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: authCorsHeaders });

  const auth = await requireCronOrUser(req);
  if (!auth.ok) return auth.response;

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const { data: due, error } = await supabase.rpc("jobs_due_auto_review_request");
    if (error) return json(500, { error: error.message });

    const rows = (due ?? []) as { job_id: string }[];
    let sent = 0;
    let skipped = 0;
    const failures: { job_id: string; reason: string }[] = [];

    for (const row of rows) {
      const { data, error: sendErr } = await supabase.rpc("send_job_review_request_auto", { p_job_id: row.job_id });
      if (sendErr) {
        failures.push({ job_id: row.job_id, reason: sendErr.message });
        continue;
      }
      if (data?.ok) sent += 1;
      else skipped += 1;
    }

    return json(200, { ok: true, due: rows.length, sent, skipped, failures });
  } catch (err) {
    console.error("auto-review-requests error:", err);
    return json(500, { error: String((err as Error)?.message ?? err) });
  }
});
