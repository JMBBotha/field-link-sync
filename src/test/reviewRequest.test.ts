import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  alreadyRequested,
  canOfferReviewRequest,
  dueForAutoReview,
  isHttpsReviewUrl,
  normalizeReviewUrl,
  reviewCopyHasForbiddenBrand,
  reviewRequestBody,
  reviewRequestHtml,
  reviewRequestSubject,
  reviewUrlError,
} from "@/lib/reviewRequest";

const SAMPLE = {
  customerFirstName: "Thabo",
  companyName: "Cape Air Care",
  googleReviewUrl: "https://g.page/r/demo-review",
};

const NEW_FILES = [
  "src/components/settings/ReviewRequestSettingsCard.tsx",
  "src/components/jobs/ReviewRequestPanel.tsx",
  "src/components/jobs/ReviewRequestJobActions.tsx",
  "src/hooks/useCompanyReviewSettings.ts",
  "src/harnessPostJobReview.tsx",
  "supabase/functions/auto-review-requests/index.ts",
  "supabase/migrations/20261226190000_post_job_google_review.sql",
];

describe("review request template", () => {
  it("uses the brand subject and body", () => {
    expect(reviewRequestSubject("Cape Air Care")).toBe("Quick favour after today's aircon visit — Cape Air Care");
    expect(reviewRequestBody(SAMPLE)).toBe([
      "Hi Thabo,",
      "",
      "Thanks for choosing Cape Air Care today! How did everything go with our team?",
      "",
      "If you're happy with the work, a quick 30-second Google review helps other homeowners find us:",
      "https://g.page/r/demo-review",
      "",
      "If anything wasn't 100%, just reply to this message and we'll sort it out straight away.",
      "",
      "Thanks again,",
      "Cape Air Care",
    ].join("\n"));
    expect(reviewRequestHtml(SAMPLE)).toContain("Hi Thabo,");
    expect(reviewRequestHtml(SAMPLE)).toContain("https://g.page/r/demo-review");
  });

  it("falls back to the first word of the customer name", () => {
    expect(reviewRequestBody({ customerName: "Lerato Mokoena", companyName: "Cape Air Care", googleReviewUrl: SAMPLE.googleReviewUrl }))
      .toMatch(/^Hi Lerato,/);
  });
});

describe("brand guardrails", () => {
  it("keeps WhatsApp, the 0800 number, t/a and PayFast out of the template and new files", () => {
    const blob = [
      reviewRequestSubject(SAMPLE.companyName),
      reviewRequestBody(SAMPLE),
      reviewRequestHtml(SAMPLE),
      ...NEW_FILES.map((f) => readFileSync(f, "utf8")),
    ].join("\n");
    expect(reviewCopyHasForbiddenBrand(blob)).toBe(false);
    expect(blob).not.toMatch(/whatsapp/i);
    expect(blob).not.toMatch(/0800\s*232\s*665/);
    expect(blob).not.toMatch(/\bt\/a\b/i);
    expect(blob).not.toMatch(/payfast/i);
  });
});

describe("Google review URL validation", () => {
  it("accepts https links and rejects everything else", () => {
    expect(isHttpsReviewUrl("https://g.page/r/demo-review")).toBe(true);
    expect(isHttpsReviewUrl("https://search.google.com/local/writereview?placeid=abc")).toBe(true);
    expect(normalizeReviewUrl("  https://maps.app.goo.gl/xyz  ")).toBe("https://maps.app.goo.gl/xyz");
    expect(isHttpsReviewUrl("http://g.page/r/demo-review")).toBe(false);
    expect(isHttpsReviewUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsReviewUrl("g.page/r/demo")).toBe(false);
    expect(reviewUrlError("http://example.com")).toMatch(/https:\/\//);
    expect(reviewUrlError("")).toBeNull();
  });
});

describe("review_requested_at duplicate guard", () => {
  const ready = {
    status: "completed",
    googleReviewUrl: SAMPLE.googleReviewUrl,
    contact: { email: "thabo@example.com", phone: "0820000000" },
    reviewRequestedAt: null as string | null,
  };

  it("offers the button only on a completed job with a link and contact, and never twice", () => {
    expect(canOfferReviewRequest(ready)).toBe(true);
    expect(canOfferReviewRequest({ ...ready, status: "in_progress" })).toBe(false);
    expect(canOfferReviewRequest({ ...ready, googleReviewUrl: null })).toBe(false);
    expect(canOfferReviewRequest({ ...ready, contact: { email: null, phone: null } })).toBe(false);
    expect(canOfferReviewRequest({ ...ready, reviewRequestedAt: "2026-12-26T12:00:00Z" })).toBe(false);
    expect(alreadyRequested("2026-12-26T12:00:00Z")).toBe(true);
    expect(alreadyRequested(null)).toBe(false);
  });

  it("auto-send waits 2 hours, stays off by default, and skips a job already asked", () => {
    const now = new Date("2026-12-26T14:00:00Z");
    const base = {
      autoEnabled: true,
      googleReviewUrl: SAMPLE.googleReviewUrl,
      status: "completed",
      completedAt: "2026-12-26T11:59:00Z",
      reviewRequestedAt: null as string | null,
      email: "thabo@example.com",
      now,
    };
    expect(dueForAutoReview({ ...base, autoEnabled: false })).toBe(false);
    expect(dueForAutoReview({ ...base, completedAt: "2026-12-26T12:30:00Z" })).toBe(false);
    expect(dueForAutoReview(base)).toBe(true);
    expect(dueForAutoReview({ ...base, reviewRequestedAt: "2026-12-26T13:00:00Z" })).toBe(false);
  });

  it("migration stamps once and refuses a second ask", () => {
    const sql = readFileSync("supabase/migrations/20261226190000_post_job_google_review.sql", "utf8");
    expect(sql).toContain("google_review_url");
    expect(sql).toContain("auto_review_request_enabled boolean NOT NULL DEFAULT false");
    expect(sql).toContain("review_requested_at");
    expect(sql).toContain("Review already requested for this job");
    expect(sql).toContain("WHERE id = j.id AND review_requested_at IS NULL");
    expect(sql).toContain("GRANT SELECT (google_review_url, auto_review_request_enabled)");
  });
});
