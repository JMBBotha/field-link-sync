import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("@/components/calls/CallRecordingPlayer", () => ({ default: () => null }));

import {
  MASSAIR_COMPANY_ID,
  FIRST_ONSITE_QUESTION,
  PREP_ROOM_COUNT_OPTIONS,
  PREP_ROOM_TYPE_OPTIONS,
  btuBandForArea,
  buildPreVisitBrief,
  buildPrivacySafeBriefNotification,
  checkBriefEligibility,
  decideBriefTiming,
  eveningBefore1800Sast,
  resolveBriefRecipient,
  resolveSiteLocation,
  type DbPriceOption,
} from "@/lib/presalesBrief";
import { notificationHref } from "@/components/notifications/NotificationsList";
import { sectionOf } from "@/components/notifications/notificationSections";

const SAMPLE_DB_PRICES: DbPriceOption[] = [
  { productId: "p1", supplierId: "sup-1", brand: "Samsung", model: "AR3000 9K", btu: 9000, tier: "entry", sellPriceInclVat: 11199 },
  { productId: "p2", supplierId: "sup-1", brand: "Samsung", model: "AR40 9K", btu: 9000, tier: "best_seller", sellPriceInclVat: 14399 },
  { productId: "p3", supplierId: "sup-1", brand: "Samsung", model: "WindFree 9K", btu: 9000, tier: "premium", sellPriceInclVat: 17499 },
  { productId: "p4", supplierId: "sup-1", brand: "Samsung", model: "AR3000 18K", btu: 18000, tier: "entry", sellPriceInclVat: 16999 },
  { productId: "p5", supplierId: "sup-1", brand: "Samsung", model: "AR40 18K", btu: 18000, tier: "best_seller", sellPriceInclVat: 21499 },
];

describe("pre-visit sales brief: empty-section rule & Johan content rules", () => {
  it("omits all empty sections and never shows 'Not recorded' filler on low-info briefs", () => {
    const brief = buildPreVisitBrief({
      jobId: "job-low-1",
      jobNumber: "DEMO-LOW",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Sipho Fictional", leadSource: "website_form" },
    });

    expect(brief.needsSection).toBeNull();
    expect(brief.historySection).toBeNull();
    expect(brief.siteSection).toBeNull();
    expect(brief.customerPrepSection).toBeNull();
    expect(brief.roomsSection).toBeNull();
    expect(brief.optionsSection).toBeNull();
    expect(brief.installChecksSection).toBeNull();

    // Never filler text
    expect(brief.markdown).not.toMatch(/not recorded|none recorded|not checked/i);
    // No prices when there is no room info
    expect(brief.markdown).not.toMatch(/Rd[d,]*/);
    // Still has rich "Find out on site" questions
    expect(brief.findOutOnSite.length).toBeGreaterThanOrEqual(4);
  });

  it("always puts 'How do you heat the house in winter now?' first in Find out on site", () => {
    const low = buildPreVisitBrief({
      jobId: "job-1",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client A" },
    });
    const rich = buildPreVisitBrief({
      jobId: "job-2",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client B" },
      rooms: [{ name: "Bedroom", areaSqm: 14 }],
      dbPriceOptions: SAMPLE_DB_PRICES,
    });

    expect(low.findOutOnSite[0]).toBe(FIRST_ONSITE_QUESTION);
    expect(rich.findOutOnSite[0]).toBe(FIRST_ONSITE_QUESTION);
    expect(low.findOutOnSite[0]).toBe("How do you heat the house in winter now?");
  });

  it("never asks 'cooling only or heating too' or 'heating as well?' anywhere", () => {
    const brief = buildPreVisitBrief({
      jobId: "job-3",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client C" },
    });

    for (const q of brief.findOutOnSite) {
      expect(q).not.toMatch(/cooling only|heating too|heating as well|cooling, heating or both/i);
    }
    expect(brief.markdown).not.toMatch(/cooling only|heating too|heating as well|cooling, heating or both/i);

    const prepPageSrc = readFileSync("src/pages/PublicVisitPrepPage.tsx", "utf8");
    expect(prepPageSrc).not.toMatch(/cooling only|heating too|heating as well/i);
    expect(PREP_ROOM_COUNT_OPTIONS).toEqual(["1", "2", "3", "4+"]);
    expect(PREP_ROOM_TYPE_OPTIONS.map((o) => o.value)).toEqual(["bedroom", "lounge", "office", "kitchen", "other"]);
  });

  it("always shows the 'Aircons use too much power.' objection even on low-info briefs and never says 'zero'", () => {
    const low = buildPreVisitBrief({
      jobId: "job-power",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client D" },
    });

    const powerObj = low.objections.find((o) => o.prompt === "Aircons use too much power.");
    expect(powerObj).toBeDefined();
    expect(powerObj!.response).toMatch(/3–4 units of heat/i);
    expect(powerObj!.response).toMatch(/third of the power/i);
    expect(powerObj!.response).toMatch(/winter savings/i);
    expect(powerObj!.response).not.toMatch(/\bzero\b/i);
    expect(low.markdown).not.toMatch(/\bzero\b/i);
  });
});

describe("pre-visit sales brief: BTU bands, DB-only prices, and coordinates", () => {
  it("maps room areas to exact BTU bands and refers >48 m² to HVAC Design", () => {
    expect(btuBandForArea(12)).toEqual({ btu: 9000, label: "9,000 BTU", referToDesign: false });
    expect(btuBandForArea(15)).toEqual({ btu: 9000, label: "9,000 BTU", referToDesign: false });
    expect(btuBandForArea(15.5)).toEqual({ btu: 12000, label: "12,000 BTU", referToDesign: false });
    expect(btuBandForArea(24)).toEqual({ btu: 12000, label: "12,000 BTU", referToDesign: false });
    expect(btuBandForArea(30)).toEqual({ btu: 18000, label: "18,000 BTU", referToDesign: false });
    expect(btuBandForArea(48)).toEqual({ btu: 24000, label: "24,000 BTU", referToDesign: false });
    expect(btuBandForArea(52)).toEqual({ btu: null, label: "Refer to HVAC Design", referToDesign: true });
  });

  it("shows prices strictly from passed DB supplier_products and never when DB options are empty or rooms are unsized", () => {
    // Customer only tapped room types (no m² yet) -> rooms shown, NO prices
    const unsized = buildPreVisitBrief({
      jobId: "job-unsized",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client E" },
      customerPrep: { roomCount: "2", roomTypes: ["bedroom", "lounge"] },
      dbPriceOptions: SAMPLE_DB_PRICES,
    });
    expect(unsized.roomsSection?.rows.length).toBe(2);
    expect(unsized.optionsSection).toBeNull();

    // Sized rooms but empty DB catalogue -> NO hardcoded prices
    const noDb = buildPreVisitBrief({
      jobId: "job-nodb",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client F" },
      rooms: [{ name: "Main bedroom", lengthM: 3.5, widthM: 4 }],
      dbPriceOptions: [],
    });
    expect(noDb.roomsSection?.rows[0].btu).toBe(9000);
    expect(noDb.optionsSection).toBeNull();

    // Sized rooms + live DB prices -> shows Entry/Best seller/Premium from same supplier, marked check live price book
    const withDb = buildPreVisitBrief({
      jobId: "job-db",
      scheduledForIso: "2027-01-04T08:00:00Z",
      generatedAtIso: "2027-01-03T16:00:00Z",
      salespersonName: "Alex Demo",
      client: { name: "Client G" },
      rooms: [{ name: "Main bedroom", lengthM: 3.5, widthM: 4 }],
      dbPriceOptions: SAMPLE_DB_PRICES,
    });
    expect(withDb.optionsSection).not.toBeNull();
    expect(withDb.optionsSection!.groups[0].tiers.map((t) => t.tierLabel)).toEqual(["Entry", "Best seller", "Premium"]);
    expect(withDb.optionsSection!.groups[0].tiers[0].priceNote).toBe("check live price book");
    expect(withDb.markdown).toContain("AR3000 9K");
    expect(withDb.markdown).not.toMatch(/cost_price|margin|markup/i);
  });

  it("treats (0,0) coordinates as missing and falls back to address Maps link", () => {
    const zeroWithAddr = resolveSiteLocation({ address: "14 Protea Lane, Durbanville", lat: 0, lng: 0 });
    expect(zeroWithAddr?.mapsUrl).toContain("14%20Protea%20Lane");
    expect(zeroWithAddr?.streetViewUrl).toBeNull();

    const zeroNoAddr = resolveSiteLocation({ address: "Address pending", lat: 0, lng: 0 });
    expect(zeroNoAddr).toBeNull();

    const realCoords = resolveSiteLocation({ address: "28 Oak Crescent", lat: -33.8943, lng: 18.6294 });
    expect(realCoords?.mapsUrl).toContain("-33.8943,18.6294");
    expect(realCoords?.streetViewUrl).toContain("-33.8943,18.6294");
  });
});

describe("pre-visit sales brief: recipient rule & eligibility", () => {
  it("follows job_schedule > assignment > lead_agent when single person or sources agree", () => {
    expect(resolveBriefRecipient({ scheduleAgentId: "u1", assignmentProfileId: "u1", leadAgentId: "u1" })).toMatchObject({
      status: "resolved",
      recipientUserId: "u1",
      source: "job_schedule",
      conflict: false,
    });
    expect(resolveBriefRecipient({ assignmentProfileId: "u2" })).toMatchObject({
      status: "resolved",
      recipientUserId: "u2",
      source: "assignment",
      conflict: false,
    });
    expect(resolveBriefRecipient({ leadAgentId: "u3" })).toMatchObject({
      status: "resolved",
      recipientUserId: "u3",
      source: "lead_agent",
      conflict: false,
    });
  });

  it("flags a conflict instead of guessing when two sources disagree", () => {
    const res = resolveBriefRecipient({ scheduleAgentId: "u1", assignmentProfileId: "u2", leadAgentId: null });
    expect(res.status).toBe("conflict");
    expect(res.conflict).toBe(true);
    expect(res.recipientUserId).toBeNull();

    const elig = checkBriefEligibility({
      companyId: MASSAIR_COMPANY_ID,
      jobType: "sales",
      jobStatus: "scheduled",
      scheduledFor: "2027-01-05T08:00:00Z",
      recipients: { scheduleAgentId: "u1", leadAgentId: "u2" },
    });
    expect(elig.eligible).toBe(false);
    expect(elig.reason).toBe("recipient_conflict");
  });

  it("restricts eligibility to Massair CT booked unquoted sales jobs", () => {
    expect(
      checkBriefEligibility({
        companyId: "other-company",
        jobType: "sales",
        jobStatus: "scheduled",
        scheduledFor: "2027-01-05T08:00:00Z",
        recipients: { scheduleAgentId: "u1" },
      }).reason,
    ).toBe("wrong_company");

    expect(
      checkBriefEligibility({
        companyId: MASSAIR_COMPANY_ID,
        jobType: "service",
        jobStatus: "scheduled",
        scheduledFor: "2027-01-05T08:00:00Z",
        recipients: { scheduleAgentId: "u1" },
      }).reason,
    ).toBe("not_sales_job");

    expect(
      checkBriefEligibility({
        companyId: MASSAIR_COMPANY_ID,
        jobType: "quote",
        jobStatus: "scheduled",
        quoteId: "q-123",
        scheduledFor: "2027-01-05T08:00:00Z",
        recipients: { scheduleAgentId: "u1" },
      }).reason,
    ).toBe("already_quoted");
  });
});

describe("pre-visit sales brief: timing & lifecycle rules", () => {
  it("schedules for 18:00 SAST the evening before by default", () => {
    // Visit: Mon 4 Jan 2027 at 10:00 SAST (08:00Z)
    // Evening before: Sun 3 Jan 2027 at 18:00 SAST (16:00Z)
    expect(eveningBefore1800Sast("2027-01-04T08:00:00Z").toISOString()).toBe("2027-01-03T16:00:00.000Z");

    const decision = decideBriefTiming({
      scheduledForIso: "2027-01-04T08:00:00Z",
      bookedOrAssignedAtIso: "2027-01-02T10:00:00Z",
      nowIso: "2027-01-03T09:00:00Z",
      recipientUserId: "u1",
    });
    expect(decision.action).toBe("schedule");
    expect(decision.sendAtIso).toBe("2027-01-03T16:00:00.000Z");
  });

  it("sends 2 hours before when booked after 18:00 SAST the evening before, or immediately if <2h away", () => {
    // Booked on morning of visit at 06:30 SAST (04:30Z) for 13:00 SAST (11:00Z) -> send at 11:00 SAST (09:00Z)
    const sameDay = decideBriefTiming({
      scheduledForIso: "2027-01-04T11:00:00Z",
      bookedOrAssignedAtIso: "2027-01-04T04:30:00Z",
      nowIso: "2027-01-04T05:00:00Z",
      recipientUserId: "u1",
    });
    expect(sameDay.action).toBe("schedule");
    expect(sameDay.sendAtIso).toBe("2027-01-04T09:00:00.000Z");

    // Booked 90 minutes before visit -> send immediately
    const urgent = decideBriefTiming({
      scheduledForIso: "2027-01-04T11:00:00Z",
      bookedOrAssignedAtIso: "2027-01-04T09:30:00Z",
      nowIso: "2027-01-04T09:31:00Z",
      recipientUserId: "u1",
    });
    expect(urgent.action).toBe("send_now");
    expect(urgent.sendAtIso).toBe("2027-01-04T09:31:00.000Z");
  });

  it("handles reschedule (pending vs sent), reassign, and cancel cleanly", () => {
    const reschedPending = decideBriefTiming({
      scheduledForIso: "2027-01-05T08:00:00Z",
      bookedOrAssignedAtIso: "2027-01-02T10:00:00Z",
      nowIso: "2027-01-03T10:00:00Z",
      recipientUserId: "u1",
      existingBrief: { status: "pending", scheduledForIso: "2027-01-04T08:00:00Z", recipientUserId: "u1", appointmentVersion: 1 },
    });
    expect(reschedPending.action).toBe("replace_pending");
    expect(reschedPending.isUpdate).toBe(false);
    expect(reschedPending.appointmentVersion).toBe(2);

    const reschedSent = decideBriefTiming({
      scheduledForIso: "2027-01-04T12:00:00Z",
      bookedOrAssignedAtIso: "2027-01-02T10:00:00Z",
      nowIso: "2027-01-04T07:00:00Z",
      recipientUserId: "u1",
      existingBrief: { status: "sent", scheduledForIso: "2027-01-04T08:00:00Z", recipientUserId: "u1", appointmentVersion: 1 },
    });
    expect(reschedSent.action).toBe("send_update");
    expect(reschedSent.isUpdate).toBe(true);
    expect(reschedSent.appointmentVersion).toBe(2);

    const reassign = decideBriefTiming({
      scheduledForIso: "2027-01-04T08:00:00Z",
      bookedOrAssignedAtIso: "2027-01-03T17:00:00Z",
      nowIso: "2027-01-03T17:05:00Z",
      recipientUserId: "u2",
      existingBrief: { status: "sent", scheduledForIso: "2027-01-04T08:00:00Z", recipientUserId: "u1", appointmentVersion: 1 },
    });
    expect(reassign.action).toBe("reassign");
    expect(reassign.appointmentVersion).toBe(2);

    const cancel = decideBriefTiming({
      scheduledForIso: "2027-01-04T08:00:00Z",
      bookedOrAssignedAtIso: "2027-01-02T10:00:00Z",
      nowIso: "2027-01-03T10:00:00Z",
      jobStatus: "cancelled",
      recipientUserId: "u1",
      existingBrief: { status: "pending", scheduledForIso: "2027-01-04T08:00:00Z", recipientUserId: "u1", appointmentVersion: 1 },
    });
    expect(cancel.action).toBe("cancel");
  });
});

describe("pre-visit sales brief: notifications, sync & brand rules", () => {
  it("routes pre_visit_brief notifications to the job brief anchor and lands in Jobs section", () => {
    expect(notificationHref("pre_visit_brief", "job-99", "sales")).toBe("/admin/jobs/job-99#pre-visit-brief");
    expect(notificationHref("pre_visit_brief", "job-99", "admin")).toBe("/admin/jobs/job-99#pre-visit-brief");
    expect(sectionOf({ type: "pre_visit_brief" })).toBe("jobs");

    const n = buildPrivacySafeBriefNotification({ isUpdate: false });
    expect(n.title).not.toMatch(/Thandi|Sipho|0800 232 665|WhatsApp/i);
    expect(n.body).not.toMatch(/Thandi|Sipho|0800 232 665|WhatsApp/i);
  });

  it("keeps browser and edge copies of presalesBrief.ts identical", () => {
    const webCopy = readFileSync("src/lib/presalesBrief.ts", "utf8");
    const edgeCopy = readFileSync("supabase/functions/_shared/presalesBrief.ts", "utf8");
    expect(webCopy).toBe(edgeCopy);
  });

  it("enforces Massair CT brand rules across new files", () => {
    const files = [
      "src/lib/presalesBrief.ts",
      "src/components/sales/PreVisitSalesBriefCard.tsx",
      "src/pages/PublicVisitPrepPage.tsx",
      "supabase/migrations/20270102170000_presales_brief_core.sql",
    ];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/\bt\/a\b/i);
      expect(src).not.toMatch(/0800\s*232\s*665/);
      expect(src).not.toMatch(/payfast/i);
    }
    const prepSrc = readFileSync("src/pages/PublicVisitPrepPage.tsx", "utf8");
    expect(prepSrc).not.toMatch(/whatsapp/i);
  });
});

describe("pre-visit sales brief: live schema compatibility", () => {
  it("does not default prep tokens with the unsupported base64url encoding", () => {
    const sql = readFileSync("supabase/migrations/20270102170000_presales_brief_core.sql", "utf8");
    expect(sql).not.toMatch(/base64url/);
    expect(sql).toMatch(/public_token text NOT NULL UNIQUE DEFAULT gen_random_uuid\(\)::text/);
  });

  it("does not read assignments.updated_at or leads.updated_at", () => {
    const src = readFileSync("supabase/functions/dispatch-presales-briefs/index.ts", "utf8");
    expect(src).not.toMatch(/profile_id, status, updated_at/);
    expect(src).not.toMatch(/call_summary, created_at, updated_at/);
    expect(src).toMatch(/profile_id, status, created_at/);
    expect(src).toMatch(/assign\?\.created_at/);
  });

  it("schedules the dispatcher with the existing apikey and cron_token cron pattern", () => {
    const sql = readFileSync("supabase/migrations/20270102171000_presales_brief_cron.sql", "utf8");
    expect(sql).toMatch(/'apikey'/);
    expect(sql).toMatch(/'x-cron-key'/);
    expect(sql).toMatch(/cron_token/);
    expect(sql).not.toMatch(/email_webhook_token/);
    const fn = readFileSync("supabase/functions/dispatch-presales-briefs/index.ts", "utf8");
    expect(fn).toMatch(/x-cron-key/);
    expect(fn).toMatch(/cron_token/);
  });
});
