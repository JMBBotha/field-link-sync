import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("Cancelling also closes the linked request (Johan 15 Dec 2026)", () => {
  const sql = readFileSync("supabase/manual/20261215090000_cancel_closes_request.sql", "utf8");
  it("cancel_job closes the linked open request and logs it", () => {
    const fn = sql.slice(sql.indexOf("FUNCTION public.cancel_job"), sql.indexOf("FUNCTION public.reopen_cancelled_job"));
    expect(fn).toContain("UPDATE public.requests r SET status = 'closed'");
    expect(fn).toContain("Closed with cancelled job: ");
  });
  it("reopen_cancelled_job restores only requests closed with the job", () => {
    const fn = sql.slice(sql.indexOf("FUNCTION public.reopen_cancelled_job"), sql.indexOf("FUNCTION public.sync_request_on_lead_cancel"));
    expect(fn).toContain("SET status = 'open'");
    expect(fn).toContain("LIKE 'Closed with cancelled job%'");
  });
  it("a request cancelled from the Jobs page closes its request, and reopening restores it", () => {
    expect(sql).toContain("CREATE TRIGGER trg_sync_request_on_lead_cancel");
    expect(sql).toContain("'Closed with cancelled request'");
    expect(sql).toContain("LIKE 'Closed with cancelled request%'");
  });
  it("the phone Cancelled list wraps the reason to two lines", () => {
    const view = readFileSync("src/components/jobs/calm/JobsCalmView.tsx", "utf8");
    expect(view).toContain('className="line-clamp-2 break-words text-caption');
  });
});
