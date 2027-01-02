/**
 * dispatch-presales-briefs
 *
 * Scheduled every 15 minutes by pg_cron (see 20270102171000_presales_brief_cron.sql).
 * Generates and delivers one-page pre-visit sales briefs for booked Massair CT SALES jobs.
 *
 * Rules:
 * - Only Massair CT (Pty) Ltd booked sales jobs with an assigned person and a scheduled_for time.
 * - Recipient priority: job_schedules.agent_id > assignments.profile_id > leads.assigned_agent_id.
 *   If two or more sources disagree, flag recipient_conflict on the job instead of guessing.
 * - Timing: 18:00 SAST the evening before; if booked/assigned after that, 2h before; if <2h away, immediately.
 * - Reschedule: replace pending brief, or send a short "updated" brief if already sent.
 * - Reassign: supersede previous salesperson's brief and send only to the new salesperson.
 * - Cancel: mark pending brief cancelled and send nothing further.
 * - Delivery: in-app Field Lynk notification (public.notifications) with ZERO client details in preview.
 * - Prices: read live from supplier_products + shop_tier_map; never hardcoded; never costs or margins.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  MASSAIR_COMPANY_ID,
  buildPreVisitBrief,
  buildPrivacySafeBriefNotification,
  checkBriefEligibility,
  decideBriefTiming,
  type DbPriceOption,
  type PrepRoomCount,
  type PrepRoomType,
} from "../_shared/presalesBrief.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key, x-brief-cron-token",
};

function mapShopTier(raw: string): "entry" | "best_seller" | "premium" | null {
  if (raw === "entry") return "entry";
  if (raw === "inverter") return "best_seller";
  if (raw === "windfree") return "premium";
  return null;
}

async function fetchLivePriceOptions(db: any, companyId: string): Promise<DbPriceOption[]> {
  const { data: tierRows } = await db
    .from("shop_tier_map")
    .select(
      "btu, tier, product_id, supplier_products(id, supplier_id, brand, model, selling_price, sell_price_incl_vat, is_active, archived, is_price_on_request)",
    )
    .eq("company_id", companyId)
    .eq("active", true)
    .in("tier", ["entry", "inverter", "windfree"]);

  const out: DbPriceOption[] = [];
  for (const row of tierRows ?? []) {
    const sp = row.supplier_products;
    const tier = mapShopTier(row.tier);
    if (!sp || !tier) continue;
    if (sp.is_active === false || sp.archived === true || sp.is_price_on_request === true) continue;
    const btu = Number(row.btu);
    if (btu !== 9000 && btu !== 12000 && btu !== 18000 && btu !== 24000) continue;
    const sellIncl =
      Number(sp.sell_price_incl_vat) > 0
        ? Number(sp.sell_price_incl_vat)
        : Number(sp.selling_price) > 0
          ? Math.round(Number(sp.selling_price) * 1.15)
          : 0;
    if (sellIncl <= 0) continue;
    out.push({
      productId: String(sp.id),
      supplierId: String(sp.supplier_id ?? "default"),
      brand: String(sp.brand ?? "Samsung"),
      model: String(sp.model ?? ""),
      btu,
      tier,
      sellPriceInclVat: sellIncl,
    });
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // Authenticate cron token or service_role bearer
  const authHeader = req.headers.get("authorization") ?? "";
  const cronHeader = req.headers.get("x-cron-key") ?? req.headers.get("x-brief-cron-token") ?? "";
  const isServiceRole = authHeader === `Bearer ${serviceKey}`;
  if (!isServiceRole) {
    const { data: cfg } = await db.from("app_webhook_config").select("cron_token").order("id", { ascending: true }).limit(1).maybeSingle();
    if (!cfg?.cron_token || cronHeader !== String(cfg.cron_token)) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  let body: { job_id?: string } = {};
  try {
    if (req.method === "POST") body = await req.json();
  } catch {
    body = {};
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const horizonIso = new Date(now.getTime() + 48 * 3600 * 1000).toISOString();

  let jobsQuery = db
    .from("jobs")
    .select(
      "id, company_id, lead_id, customer_id, location_id, quote_id, job_type, status, title, description, address, lat, lng, scheduled_for, created_at, updated_at",
    )
    .eq("company_id", MASSAIR_COMPANY_ID);

  if (body.job_id) {
    jobsQuery = jobsQuery.eq("id", body.job_id);
  } else {
    jobsQuery = jobsQuery.not("scheduled_for", "is", null).gte("scheduled_for", nowIso).lte("scheduled_for", horizonIso);
  }

  const { data: jobs, error: jobsErr } = await jobsQuery;
  if (jobsErr) {
    return new Response(JSON.stringify({ error: jobsErr.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const livePrices = await fetchLivePriceOptions(db, MASSAIR_COMPANY_ID);
  const results: { jobId: string; outcome: string }[] = [];

  for (const job of jobs ?? []) {
    // Load lead, schedule, assignments, existing briefs in parallel
    const [leadRes, schedRes, assignRes, existingBriefRes] = await Promise.all([
      job.lead_id
        ? db
            .from("leads")
            .select(
              "id, primary_intent, assigned_agent_id, customer_name, customer_phone, customer_address, latitude, longitude, source, notes, job_info, call_summary, created_at",
            )
            .eq("id", job.lead_id)
            .eq("company_id", MASSAIR_COMPANY_ID)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      db
        .from("job_schedules")
        .select("agent_id, scheduled_date, start_time, updated_at")
        .eq("job_id", job.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db
        .from("assignments")
        .select("profile_id, status, created_at")
        .eq("job_id", job.id)
        .not("status", "in", '("declined","rejected","cancelled")')
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db
        .from("sales_visit_briefs")
        .select("id, status, scheduled_for, recipient_user_id, appointment_version")
        .eq("job_id", job.id)
        .eq("company_id", MASSAIR_COMPANY_ID)
        .order("appointment_version", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const lead = leadRes.data;
    const sched = schedRes.data;
    const assign = assignRes.data;
    const existingBrief = existingBriefRes.data;

    // Handle cancelled jobs immediately
    if (String(job.status ?? "").toLowerCase() === "cancelled" || String(job.status ?? "").toLowerCase() === "canceled") {
      if (existingBrief && existingBrief.status === "pending") {
        await db.from("sales_visit_briefs").update({ status: "cancelled", updated_at: nowIso }).eq("id", existingBrief.id);
      }
      results.push({ jobId: job.id, outcome: "cancelled" });
      continue;
    }

    const eligibility = checkBriefEligibility({
      companyId: job.company_id,
      jobType: job.job_type,
      leadPrimaryIntent: lead?.primary_intent ?? null,
      jobStatus: job.status,
      quoteId: job.quote_id,
      scheduledFor: job.scheduled_for,
      recipients: {
        scheduleAgentId: sched?.agent_id ?? null,
        assignmentProfileId: assign?.profile_id ?? null,
        leadAgentId: lead?.assigned_agent_id ?? null,
      },
    });

    if (eligibility.reason === "recipient_conflict") {
      // Flag conflict on the job instead of guessing
      await db.from("sales_visit_briefs").insert({
        company_id: job.company_id,
        job_id: job.id,
        lead_id: job.lead_id,
        recipient_user_id: null,
        appointment_version: (existingBrief?.appointment_version ?? 0) + 1,
        scheduled_for: job.scheduled_for,
        recipient_rule_source: "conflict",
        recipient_conflict: true,
        recipient_conflict_details: eligibility.recipient.candidates,
        brief_payload: {},
        brief_markdown: "",
        status: "conflict",
        generated_at: nowIso,
      });
      results.push({ jobId: job.id, outcome: "recipient_conflict_flagged" });
      continue;
    }

    if (!eligibility.eligible || !eligibility.recipient.recipientUserId) {
      results.push({ jobId: job.id, outcome: `skipped:${eligibility.reason}` });
      continue;
    }

    const recipientId = eligibility.recipient.recipientUserId;
    const bookedOrAssignedAt =
      assign?.created_at ?? sched?.updated_at ?? job.created_at ?? nowIso;

    const timing = decideBriefTiming({
      scheduledForIso: job.scheduled_for,
      bookedOrAssignedAtIso: bookedOrAssignedAt,
      nowIso,
      jobStatus: job.status,
      recipientUserId: recipientId,
      existingBrief: existingBrief
        ? {
            status: existingBrief.status,
            scheduledForIso: existingBrief.scheduled_for,
            recipientUserId: existingBrief.recipient_user_id,
            appointmentVersion: existingBrief.appointment_version,
          }
        : null,
    });

    if (timing.action === "noop") {
      results.push({ jobId: job.id, outcome: `noop:${timing.reason}` });
      continue;
    }

    // Supersede old brief when rescheduling or reassigning
    if (existingBrief && (timing.action === "replace_pending" || timing.action === "send_update" || timing.action === "reassign")) {
      await db
        .from("sales_visit_briefs")
        .update({ status: "superseded", updated_at: nowIso })
        .eq("job_id", job.id)
        .in("status", ["pending", "sent"]);
    }

    // Gather existing job/client records (Massair CT only)
    const [custRes, locRes, profileRes, prepRes, pastJobsRes, pastQuotesRes, equipRes, surveyRes] = await Promise.all([
      job.customer_id
        ? db
            .from("customers")
            .select("name, phone, preferred_contact_method, lead_source, address")
            .eq("id", job.customer_id)
            .eq("company_id", MASSAIR_COMPANY_ID)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      job.location_id
        ? db.from("customer_locations").select("address").eq("id", job.location_id).maybeSingle()
        : Promise.resolve({ data: null }),
      db.from("profiles").select("full_name").eq("id", recipientId).maybeSingle(),
      db
        .from("sales_visit_prep_tokens")
        .select("room_count, room_types, photo_paths, skipped, submitted_at")
        .eq("job_id", job.id)
        .maybeSingle(),
      job.customer_id
        ? db
            .from("jobs")
            .select("id, title, job_type, status, scheduled_for")
            .eq("company_id", MASSAIR_COMPANY_ID)
            .eq("customer_id", job.customer_id)
            .neq("id", job.id)
            .order("scheduled_for", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
      job.customer_id
        ? db
            .from("quotes")
            .select("id, quote_number, status, total, created_at")
            .eq("company_id", MASSAIR_COMPANY_ID)
            .eq("customer_id", job.customer_id)
            .order("created_at", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
      job.customer_id
        ? db
            .from("equipment")
            .select("brand, model, location")
            .eq("customer_id", job.customer_id)
            .limit(10)
        : Promise.resolve({ data: [] }),
      job.lead_id
        ? db
            .from("site_surveys")
            .select("access_note, access_flags")
            .eq("lead_id", job.lead_id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const cust = custRes.data;
    const prep = prepRes.data;

    const brief = buildPreVisitBrief({
      jobId: job.id,
      scheduledForIso: job.scheduled_for,
      generatedAtIso: nowIso,
      salespersonName: profileRes.data?.full_name || "Salesperson",
      isUpdate: timing.isUpdate,
      client: {
        name: cust?.name || lead?.customer_name || null,
        phone: cust?.phone || lead?.customer_phone || null,
        preferredContact: cust?.preferred_contact_method || null,
        leadSource: lead?.source || cust?.lead_source || null,
      },
      needs: {
        summary: job.description || lead?.job_info || null,
        leadNotes: lead?.notes || null,
        callSummary: lead?.call_summary || null,
      },
      site: {
        address: job.address || locRes.data?.address || lead?.customer_address || cust?.address || null,
        lat: job.lat ?? lead?.latitude ?? null,
        lng: job.lng ?? lead?.longitude ?? null,
        accessNote: surveyRes.data?.access_note ?? null,
        accessFlags: Array.isArray(surveyRes.data?.access_flags) ? surveyRes.data.access_flags : [],
      },
      history: {
        pastJobs: (pastJobsRes.data ?? []).map((pj: any) => ({
          id: pj.id,
          title: pj.title,
          jobType: pj.job_type,
          status: pj.status,
          dateLabel: pj.scheduled_for ? String(pj.scheduled_for).slice(0, 10) : null,
        })),
        pastQuotes: (pastQuotesRes.data ?? []).map((pq: any) => ({
          id: pq.id,
          quoteNumber: pq.quote_number,
          status: pq.status,
          totalInclVat: typeof pq.total === "number" ? pq.total : null,
          dateLabel: pq.created_at ? String(pq.created_at).slice(0, 10) : null,
        })),
        equipment: (equipRes.data ?? []).map((eq: any) => ({
          label: [eq.brand, eq.model].filter(Boolean).join(" ") || "Installed unit",
          location: eq.location ?? null,
        })),
      },
      customerPrep: prep
        ? {
            roomCount: (prep.room_count as PrepRoomCount | null) ?? null,
            roomTypes: (Array.isArray(prep.room_types) ? prep.room_types : []) as PrepRoomType[],
            photoUrls: Array.isArray(prep.photo_paths) ? prep.photo_paths : [],
            skipped: !!prep.skipped,
            submittedAt: prep.submitted_at ?? null,
          }
        : null,
      dbPriceOptions: livePrices,
    });

    const sendNow =
      timing.action === "send_now" ||
      (timing.sendAtIso !== null && new Date(timing.sendAtIso).getTime() <= now.getTime());

    let notificationId: string | null = null;
    if (sendNow) {
      const notifPayload = buildPrivacySafeBriefNotification({ isUpdate: timing.isUpdate });
      const { data: notif } = await db
        .from("notifications")
        .insert({
          user_id: recipientId,
          type: notifPayload.type,
          title: notifPayload.title,
          body: notifPayload.body,
          related_id: job.id,
          read: false,
        })
        .select("id")
        .single();
      notificationId = notif?.id ?? null;
    }

    await db.from("sales_visit_briefs").upsert(
      {
        company_id: job.company_id,
        job_id: job.id,
        lead_id: job.lead_id,
        recipient_user_id: recipientId,
        appointment_version: timing.appointmentVersion,
        scheduled_for: job.scheduled_for,
        is_update: timing.isUpdate,
        recipient_rule_source: eligibility.recipient.source,
        recipient_conflict: false,
        recipient_conflict_details: null,
        brief_payload: brief,
        brief_markdown: brief.markdown,
        status: sendNow ? "sent" : "pending",
        generated_at: nowIso,
        scheduled_send_at: timing.sendAtIso,
        sent_at: sendNow ? nowIso : null,
        notification_id: notificationId,
        updated_at: nowIso,
      },
      { onConflict: "job_id,recipient_user_id,appointment_version" },
    );

    results.push({ jobId: job.id, outcome: sendNow ? "sent" : "scheduled" });
  }

  return new Response(JSON.stringify({ ok: true, processed: results.length, results }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
