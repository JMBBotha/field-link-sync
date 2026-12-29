// Stage-2 follow-up drafts and cron/HTTP log retention. PGlite only. No production database.
// node supabase/tests/cron_log_retention/run.mjs
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "../../..");
const mig = fs.readFileSync(
  path.join(root, "supabase/migrations/20261229120000_cron_log_retention_and_followup_stage.sql"),
  "utf8",
);

const db = new PGlite();
let fail = 0;
const ok = (c, m) => {
  console.log((c ? "ok  " : "FAIL") + " " + m);
  if (!c) fail++;
};
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await q(sql, params))[0])[0];

await db.exec(fs.readFileSync(path.join(here, "stub.sql"), "utf8"));

await q(`INSERT INTO cron.job_run_details (jobid, start_time, status) VALUES
  (1, now() - interval '8 days', 'succeeded'),
  (1, now() - interval '2 days', 'succeeded')`);
await q(`INSERT INTO net._http_response (created, status_code) VALUES
  (now() - interval '2 days', 200),
  (now() - interval '2 hours', 200)`);

let stage2Before = "inserted";
try {
  await q(`INSERT INTO public.payment_followups (stage, step) VALUES (2, 'plus2')`);
} catch (e) {
  stage2Before = String(e.message || e);
}
ok(stage2Before !== "inserted" && /payment_followups_stage_check/.test(stage2Before), "stage 2 is rejected before the migration");

await db.exec(mig);

await q(`INSERT INTO public.payment_followups (stage, step) VALUES (2, 'plus2')`);
ok(Number(await one(`SELECT count(*) FROM public.payment_followups WHERE stage = 2 AND step = 'plus2'`)) === 1, "stage 2 plus2 draft inserts after the migration");

let badStage = "inserted";
try {
  await q(`INSERT INTO public.payment_followups (stage, step) VALUES (5, 'manual')`);
} catch (e) {
  badStage = String(e.message || e);
}
ok(badStage !== "inserted" && /payment_followups_stage_check/.test(badStage), "stage 5 is still rejected");

ok(Number(await one(`SELECT count(*) FROM cron.job_run_details`)) === 1, "cron history older than 7 days is removed");
ok(Number(await one(`SELECT count(*) FROM net._http_response`)) === 1, "HTTP responses older than 1 day are removed");

const job = (await q(`SELECT schedule, command FROM cron.job WHERE jobname = 'cron-http-log-retention'`))[0];
ok(job?.schedule === "0 0 * * *", "retention job is scheduled at 00:00 UTC");
ok(job?.command === "SELECT public.cleanup_cron_http_logs()", "retention job calls the cleanup function");

await db.exec(mig);
ok(Number(await one(`SELECT count(*) FROM cron.job WHERE jobname = 'cron-http-log-retention'`)) === 1, "re-applying the migration keeps a single retention job");
ok(Number(await one(`SELECT count(*) FROM cron.job_run_details`)) === 1, "second cleanup leaves recent cron history");
ok(Number(await one(`SELECT count(*) FROM net._http_response`)) === 1, "second cleanup leaves recent HTTP responses");

if (fail) {
  console.error(fail + " failed");
  process.exit(1);
}
console.log("all passed");
