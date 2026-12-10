import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callerCanUseCompany } from "../_shared/auth.ts";
import { admin, corsHeaders, createNextOffer, escalate, json, leadHasLocation, requireDispatcher, DEFAULT_RADIUS_KM } from "../_shared/dispatch.ts";
import { companyIsActive } from "../_shared/companyActive.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await requireDispatcher(req);
    if (!auth.ok) return auth.response;

    const { lead_id, radius_km } = await req.json();
    if (!lead_id) return json({ error: "lead_id is required" }, 400);

    const db = admin();
    const { data: leadCo } = await db.from("leads").select("company_id").eq("id", lead_id).maybeSingle();
    if (!leadCo) return json({ error: "Lead not found" }, 404);
    // A dispatcher may only route leads of their own company.
    if (!(await callerCanUseCompany(auth.userId, leadCo.company_id))) return json({ error: "Lead not found" }, 404);
    if (!(await companyIsActive(db, leadCo.company_id))) {
      return json({ success: true, skipped: true, reason: "company_archived" });
    }

    // Leads without a geo point can never be matched — queue instead of failing.
    if (!(await leadHasLocation(db, lead_id))) {
      const { data: lead } = await db
        .from("leads")
        .select("id, company_id, customer_name, priority")
        .eq("id", lead_id)
        .maybeSingle();
      if (!lead) return json({ error: "Lead not found" }, 404);
      await escalate(db, lead, "Lead has no location — manual assignment required");
      return json({ success: false, escalated: true, message: "Lead has no location; queued for manual assignment" });
    }

    const result: any = await createNextOffer(db, {
      leadId: lead_id,
      offerType: "sales_estimate",
      role: "sales_engineer",
      radiusKm: Number(radius_km) || DEFAULT_RADIUS_KM,
    });

    if (result.error) return json({ error: result.error }, result.status ?? 500);

    if (result.escalate) {
      await escalate(db, result.lead, "No available sales engineer within radius");
      return json({ success: false, escalated: true, message: "No candidates; admin notified" });
    }

    await db.from("leads").update({ lead_status: "routed" }).eq("id", lead_id);

    return json({
      success: true,
      offer_id: result.offer.id,
      staff_id: result.candidate.staff_id,
      distance_km: result.candidate.distance_km,
      expires_at: result.offer.expires_at,
    });
  } catch (err) {
    console.error("[dispatch-sales-offer]", err);
    return json({ error: "Internal server error", detail: String(err) }, 500);
  }
});
