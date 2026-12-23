import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canBlockUser,
  filterCompanies,
  filterUsers,
  formatWhen,
  planLabel,
  redactSecrets,
  stripSecretContext,
  validateAuthAction,
} from "@/lib/superAdmin";
import { SUPER_ADMIN_FIXTURE } from "@/lib/superAdminFixture";

const sql = readFileSync("supabase/migrations/20261223070000_super_admin_console.sql", "utf8");
const rollback = readFileSync("supabase/rollback/20261223070000_super_admin_console_rollback.sql", "utf8");
const edge = readFileSync("supabase/functions/super-admin-actions/index.ts", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");

describe("super-admin helpers", () => {
  it("filters users and companies from one search string", () => {
    expect(filterUsers(SUPER_ADMIN_FIXTURE.users, "thabo").map((u) => u.email)).toEqual(["thabo.demo@example.test"]);
    expect(filterCompanies(SUPER_ADMIN_FIXTURE.companies, "on_hold").map((c) => c.name)).toEqual(["Held Demo Co"]);
    expect(filterCompanies(SUPER_ADMIN_FIXTURE.companies, "grace").map((c) => c.name)).toEqual(["Cape Air Demo"]);
  });

  it("never lets Johan block himself or the platform owner email", () => {
    expect(canBlockUser({ actorId: "u-johan", targetId: "u-johan", targetEmail: "johan@0800becool.co.za" })).toBe(false);
    expect(canBlockUser({ actorId: "other", targetId: "u-johan", targetEmail: "johan@0800becool.co.za" })).toBe(false);
    expect(canBlockUser({ actorId: "u-johan", targetId: "u-thabo", targetEmail: "thabo.demo@example.test" })).toBe(true);
  });

  it("strips passwords, tokens, JWTs and long card-like numbers", () => {
    expect(redactSecrets("password=hunter2 token=abc")).toMatch(/redacted/);
    expect(redactSecrets("Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb")).toMatch(/redacted-jwt/);
    expect(redactSecrets("card 4111111111111111")).toMatch(/redacted-number/);
    expect(stripSecretContext({ password: "x", stack: "token=abc", route: "/admin" })).toEqual({
      stack: expect.stringMatching(/redacted/),
      route: "/admin",
    });
  });

  it("validates Auth Admin actions before the edge function runs them", () => {
    expect(validateAuthAction({ action: "refund", userId: "u1" }).ok).toBe(false);
    expect(validateAuthAction({ action: "ban_user", userId: "me", actorId: "me" })).toEqual({
      ok: false,
      error: "You cannot block or unblock your own account",
    });
    expect(validateAuthAction({ action: "password_reset", userId: "u-thabo" }).ok).toBe(true);
  });

  it("shows Never when a user has not signed in", () => {
    expect(formatWhen(null)).toBe("Never");
    expect(planLabel("standard", "grace")).toBe("standard · grace");
  });
});

describe("super-admin migration and edge function", () => {
  it("locks every table and RPC to is_platform_owner and keeps the audit log append-only", () => {
    expect(sql).toMatch(/is_platform_owner\(\)/);
    expect(sql).toMatch(/super_admin_audit_log is append-only/);
    expect(sql).toMatch(/BEFORE UPDATE OR DELETE ON public\.super_admin_audit_log/);
    expect(sql).toMatch(/GRANT SELECT ON public\.super_admin_audit_log TO authenticated/);
    expect(sql).not.toMatch(/FOR INSERT TO authenticated/);
    expect(sql).toMatch(/auth\.users/);
    expect(sql).toMatch(/banned_until/);
    expect(sql).toMatch(/last_sign_in_at/);
    expect(sql).toMatch(/created_at AS signup_at/);
    expect(sql).not.toMatch(/encrypted_password/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.platform_error_logs/);
    expect(sql).toMatch(/log_client_error/);
    expect(sql).toMatch(/mandy_voice_assistant/);
    expect(sql).toMatch(/is_feature_enabled/);
    expect(sql).toMatch(/super_admin_set_company_status/);
    expect(sql).toMatch(/view_as_readonly/);
  });

  it("ships matching rollback SQL and a single JWT-gated Auth Admin function", () => {
    expect(rollback).toMatch(/DROP TABLE IF EXISTS public\.super_admin_audit_log/);
    expect(rollback).toMatch(/DROP FUNCTION IF EXISTS public\.super_admin_list_users/);
    expect(config).toMatch(/\[functions\.super-admin-actions\]\nverify_jwt = true/);
    expect(edge).toMatch(/is_platform_owner/);
    expect(edge).toMatch(/resetPasswordForEmail/);
    expect(edge).toMatch(/ban_duration: BAN_DURATION/);
    expect(edge).toMatch(/ban_duration: "none"/);
    expect(edge).toMatch(/You cannot block or unblock your own account/);
    expect(edge).not.toMatch(/encrypted_password/);
  });
});
