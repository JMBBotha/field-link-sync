import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { companyIsActive } from "../_shared/companyActive.ts";
import { hangupThresholdSeconds, isBareHangup } from "../_shared/bareHangup.ts";
import { trustedCompanyId } from "../_shared/leadIntake.ts";

/**
 * receive-vapi-lead
 * 
 * Webhook endpoint that receives lead data from Vapi (via Lindy or direct).
 * Creates/finds customer, creates lead, triggers WhatsApp confirmation,
 * and finds the nearest available agent.
 * 
 * Now includes company_id for tenant isolation.
 * Strategy: Look up the company from admin_settings or use the first company as default.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key",
};

function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    digits = "27" + digits.slice(1);
  } else if (!digits.startsWith("27") && digits.length === 9) {
    digits = "27" + digits;
  }
  return "+" + digits;
}

function mapPriority(urgency?: string): string {
  switch (urgency?.toLowerCase()) {
    case "emergency": return "high";
    case "urgent": return "high";
    case "normal": return "medium";
    case "low": return "low";
    default: return "medium";
  }
}

function mapServiceType(raw?: string): string {
  if (!raw) return "General Inquiry";
  const lower = raw.toLowerCase();
  if (lower.includes("quote") || lower.includes("price") || lower.includes("estimate") || lower.includes("how much")) return "New Quote";
  if (lower.includes("quote accepted") || lower.includes("book the installation")) return "New Installation";
  if (lower.includes("repair") || lower.includes("fix") || lower.includes("broken") || lower.includes("service") || lower.includes("maintain")) return "Technical Service Call";
  if (lower.includes("install") || lower.includes("new")) return "New Quote";
  return raw;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    // Auth: if a VAPI_WEBHOOK_SECRET is configured AND the caller sent an
    // x-api-key header, it must match. Callers that cannot set custom headers
    // (Twilio Studio) may omit it — the endpoint only inserts a lead row.
    const apiKey = req.headers.get("x-api-key");
    const expectedKey = Deno.env.get("VAPI_WEBHOOK_SECRET");
    // A caller without the key can still log a lead, but can never trigger a customer message or learn who the customer is.
    const trusted = Boolean(expectedKey) && apiKey === expectedKey;
    if (expectedKey && apiKey && apiKey !== expectedKey) {
      console.error("[receive-vapi-lead] Invalid API key");
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    console.log("[receive-vapi-lead] Incoming:", JSON.stringify(body));

    const {
      caller_name,
      caller_phone,
      caller_id_phone,
      service_type,
      address,
      notes,
      urgency,
      call_duration_seconds,
      call_recording_url,
      vapi_call_id,
      source = "vapi",
      whatsapp_consent,
      company_id: bodyCompanyId,
    } = body;

    const phone = caller_phone || caller_id_phone;
    if (!phone) {
      return new Response(JSON.stringify({ error: "caller_phone is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const normalizedPhone = normalizePhone(phone);
    const callerIdNormalized = caller_id_phone ? normalizePhone(caller_id_phone) : null;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // --- Resolve company_id (phone Mandy fix, 13 Oct 2026) ---
    // Priority: trusted body.company_id > phone_company_routes (assistant / dialled number / explicit default).
    // The old "first company in DB" fallback is gone, and a caller is only matched to a customer
    // INSIDE the resolved company, so a call can never attach to another company's records.
    let resolvedCompanyId: string | null = trustedCompanyId(req, bodyCompanyId);
    if (!resolvedCompanyId) {
      const { data: routed } = await supabase.rpc("phone_route_company", {
        p_business_phone: (body as any).business_phone || (body as any).called_number || null,
        p_assistant_id: (body as any).assistant_id || (body as any).vapi_assistant_id || null,
      });
      resolvedCompanyId = (routed as string | null) || null;
    }
    if (!resolvedCompanyId) {
      console.error("[receive-vapi-lead] No company route for this call; refusing to guess.");
      return new Response(JSON.stringify({ error: "No company is set up for this phone line." }), {
        status: 422,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!(await companyIsActive(supabase, resolvedCompanyId))) {
      return new Response(JSON.stringify({ success: true, skipped: true, reason: "company_archived" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // A short hang-up with no name and no address is not a customer and not a lead.
    let hangupThreshold = 15;
    const { data: hangupSettings } = await supabase
      .from("company_settings")
      .select("sales_stage_limits")
      .eq("company_id", resolvedCompanyId)
      .limit(1)
      .maybeSingle();
    hangupThreshold = hangupThresholdSeconds((hangupSettings as { sales_stage_limits?: unknown } | null)?.sales_stage_limits);
    if (isBareHangup({
      durationSeconds: call_duration_seconds,
      thresholdSeconds: hangupThreshold,
      callerName: caller_name,
      address,
      userText: "",
    })) {
      const { error: followErr } = await supabase.rpc("log_call_admin_followup", {
        p_company: resolvedCompanyId,
        p_phone: normalizedPhone,
        p_called_at: new Date().toISOString(),
        p_duration: Math.max(0, Math.round(Number(call_duration_seconds) || 0)),
        p_call_id: null,
        p_provider_call_id: vapi_call_id || null,
      });
      if (followErr) console.error("[receive-vapi-lead] admin follow-up error:", followErr);
      return new Response(JSON.stringify({ success: true, skipped: true, reason: "bare_hangup" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const inCompany = async (custId: string | null | undefined): Promise<boolean> => {
      if (!custId) return false;
      const { data } = await supabase.from("customers").select("company_id").eq("id", custId).maybeSingle();
      return (data as { company_id?: string } | null)?.company_id === resolvedCompanyId;
    };

    // --- Step 1: Check for existing customer by phone (same company only) ---
    let customerId: string | null = null;
    let customerName = caller_name || "Unknown Caller";
    let isExistingCustomer = false;

    const { data: phoneMatchAll } = await supabase
      .rpc("check_customer_duplicates", {
        p_phone: normalizedPhone,
        p_first_name: caller_name?.split(" ")[0] || null,
        p_last_name: caller_name?.split(" ").slice(1).join(" ") || null,
      });
    const phoneMatch: any[] = [];
    for (const m of (phoneMatchAll as any[]) || []) if (await inCompany(m?.id)) phoneMatch.push(m);

    if (phoneMatch.length > 0 && phoneMatch[0].match_score >= 0.8) {
      customerId = phoneMatch[0].id;
      customerName = `${phoneMatch[0].first_name || ""} ${phoneMatch[0].last_name || ""}`.trim() || customerName;
      isExistingCustomer = true;
      console.log(`[receive-vapi-lead] Matched existing customer: ${customerName} (${customerId})`);
    } else if (callerIdNormalized && callerIdNormalized !== normalizedPhone) {
      const { data: callerIdAll } = await supabase
        .rpc("check_customer_duplicates", { p_phone: callerIdNormalized });
      const callerIdMatch: any[] = [];
      for (const m of (callerIdAll as any[]) || []) if (await inCompany(m?.id)) callerIdMatch.push(m);

      if (callerIdMatch.length > 0 && callerIdMatch[0].match_score >= 0.8) {
        customerId = callerIdMatch[0].id;
        customerName = `${callerIdMatch[0].first_name || ""} ${callerIdMatch[0].last_name || ""}`.trim() || customerName;
        isExistingCustomer = true;
        console.log(`[receive-vapi-lead] Matched via caller ID: ${customerName} (${customerId})`);
      }
    }

    async function notifyCompanyOfLead(leadId: string, leadName: string, leadService: string) {
      if (!resolvedCompanyId) return;

      const { data: recipients, error: recipientError } = await supabase
        .from("company_members")
        .select("user_id")
        .eq("company_id", resolvedCompanyId)
        .in("role", ["admin", "dispatcher"]);

      if (recipientError) {
        console.error("[receive-vapi-lead] Notification recipients error:", recipientError);
        return;
      }

      const userIds = [...new Set((recipients || []).map((member) => member.user_id).filter(Boolean))];
      for (const userId of userIds) {
        const { data: existingNotification } = await supabase
          .from("notifications")
          .select("id")
          .eq("user_id", userId)
          .eq("type", "new_lead")
          .eq("related_id", leadId)
          .limit(1)
          .maybeSingle();

        if (existingNotification) continue;

        const { error: notificationError } = await supabase.from("notifications").insert({
          user_id: userId,
          type: "new_lead",
          title: "New Lead",
          body: `${leadName} — ${leadService}`,
          read: false,
          related_id: leadId,
          metadata: { lead_id: leadId, source: "vapi" },
        });
        if (notificationError) {
          console.error("[receive-vapi-lead] In-app notification error:", notificationError);
        }
      }
    }

    // If no match, create a new customer
    if (!customerId) {
      const firstName = caller_name?.split(" ")[0] || "Unknown";
      const lastName = caller_name?.split(" ").slice(1).join(" ") || "";

      const { data: newCustomer, error: custError } = await supabase
        .from("customers")
        .insert({
          name: customerName,
          first_name: firstName,
          last_name: lastName,
          phone: normalizedPhone,
          address: address || "",
          status: "lead",
          company_id: resolvedCompanyId,
        })
        .select("id")
        .single();

      if (custError) {
        console.error("[receive-vapi-lead] Customer create error:", custError);
      } else {
        customerId = newCustomer.id;
        console.log(`[receive-vapi-lead] Created new customer: ${customerName} (${customerId})`);
      }
    }

    // --- Step 2: Enrichment-based dedup ---
    // The twilio-inbound-call function creates a placeholder lead the moment
    // the phone rings (before Vapi has a transcript). That placeholder uses
    // Twilio's CallSid, which is *different* from Vapi's `call.id`, so we
    // cannot rely on ID matching. Instead: if we find a recent lead on the
    // same phone, ENRICH it with the Vapi transcript/summary/recording/
    // service_type/priority rather than silently discarding this payload.
    const mergedServiceType = mapServiceType(service_type);
    const mergedPriority = mapPriority(urgency);
    const vapiNotesBlock = [
      `--- Vapi end-of-call update ---`,
      `Source: ${source} | Vapi call: ${vapi_call_id || "unknown"} | Caller: ${normalizedPhone}`,
      notes || "",
      call_duration_seconds ? `Call duration: ${call_duration_seconds}s` : "",
      call_recording_url ? `Recording: ${call_recording_url}` : "",
      callerIdNormalized && callerIdNormalized !== normalizedPhone
        ? `Caller ID: ${callerIdNormalized} (different from provided number)`
        : "",
    ].filter(Boolean).join("\n");

    async function enrichExistingLead(existingLeadId: string) {
      const { data: existing } = await supabase
        .from("leads")
        .select("id, customer_id, notes, service_type, priority, customer_address")
        .eq("id", existingLeadId)
        .eq("company_id", resolvedCompanyId)
        .maybeSingle();
      if (!existing) return null; // never enrich another company's lead

      const patch: Record<string, any> = {
        notes: [existing.notes || "", "", vapiNotesBlock].filter(Boolean).join("\n"),
      };
      // Upgrade placeholders written by twilio-inbound-call.
      if (!existing.service_type || existing.service_type === "General Inquiry") {
        patch.service_type = mergedServiceType;
      }
      if (!existing.priority || existing.priority === "medium") {
        patch.priority = mergedPriority;
      }
      if (
        address &&
        (!existing.customer_address ||
          existing.customer_address === "Address pending — inbound call" ||
          existing.customer_address === "Address pending — WhatsApp confirmation sent")
      ) {
        patch.customer_address = address;
      }
      if (customerId && !existing.customer_id) {
        patch.customer_id = customerId;
      }

      const { error: updErr } = await supabase.from("leads").update(patch).eq("id", existingLeadId).eq("company_id", resolvedCompanyId);
      if (updErr) console.error("[receive-vapi-lead] Enrich update error:", updErr);

      return { id: existingLeadId, customer_id: existing.customer_id ?? customerId };
    }

    // (a) Match by Vapi call id if we've seen it before.
    if (vapi_call_id) {
      const { data: sidHit } = await supabase
        .from("leads")
        .select("id")
        .eq("company_id", resolvedCompanyId)
        .ilike("notes", `%${vapi_call_id}%`)
        .limit(1)
        .maybeSingle();
      if (sidHit) {
        console.log(`[receive-vapi-lead] Enrich by Vapi call id ${vapi_call_id} → lead ${sidHit.id}`);
        const enriched = await enrichExistingLead(sidHit.id);
        // Continue on to WhatsApp queueing below by short-circuiting the create-branch.
        if (enriched) {
          return await finalizeEnriched(enriched.id, enriched.customer_id);
        }
      }
    }
    // (b) Match by phone in the last 10 minutes — this catches the Twilio
    //     placeholder lead that was created seconds before Vapi finished.
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: recentHit } = await supabase
      .from("leads")
      .select("id, created_at")
      .eq("company_id", resolvedCompanyId)
      .eq("customer_phone", normalizedPhone)
      .gte("created_at", tenMinAgo)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (recentHit) {
      console.log(`[receive-vapi-lead] Enrich recent lead ${recentHit.id} (created ${recentHit.created_at})`);
      const enriched = await enrichExistingLead(recentHit.id);
      if (enriched) {
        return await finalizeEnriched(enriched.id, enriched.customer_id);
      }
    }

    // Small helper that mirrors the WhatsApp queue + response envelope used
    // by the create-branch below, so an enriched lead still gets the
    // confirmation message and returns the same JSON shape.
    async function finalizeEnriched(leadId: string, custId: string | null) {
      await notifyCompanyOfLead(leadId, customerName, mergedServiceType);
      let whatsappQueued = false;
      const shouldSendWhatsapp = trusted && whatsapp_consent !== false &&
        (call_duration_seconds === undefined || call_duration_seconds > 15);
      if (shouldSendWhatsapp && custId) {
        // Only queue if we don't already have a pending confirmation for this lead.
        const { data: existingQueue } = await supabase
          .from("notification_queue")
          .select("id")
          .eq("lead_id", leadId)
          .eq("notification_type", "lead_confirmation")
          .in("status", ["pending", "sent"])
          .limit(1)
          .maybeSingle();
        if (!existingQueue) {
          const { error: notifError } = await supabase.from("notification_queue").insert({
            customer_id: custId,
            lead_id: leadId,
            notification_type: "lead_confirmation",
            channel: "whatsapp",
            recipient_phone: normalizedPhone,
            body: `Hi ${customerName.split(" ")[0]}! 👋 Thanks for calling 0800BeCool. ` +
              `We've received your ${mergedServiceType.toLowerCase()} request. ` +
              `Could you please confirm your address so we can get someone to you as quickly as possible? ` +
              `Reply with your street address and suburb. 🏠`,
            variables: { customer_name: customerName, service_type: mergedServiceType, lead_id: leadId },
            status: "pending",
            scheduled_at: new Date().toISOString(),
            max_attempts: 5,
          });
          if (notifError) console.error("[receive-vapi-lead] WhatsApp queue error (enrich):", notifError);
          else whatsappQueued = true;
        }
      }
      return new Response(JSON.stringify({
        success: true,
        enriched: true,
        lead_id: leadId,
        customer_id: trusted ? custId : undefined,
        whatsapp_queued: whatsappQueued,
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    // --- Step 3: Create the lead ---
    // TODO: geocode customer address and backfill latitude/longitude for map view.
    const leadData: Record<string, any> = {
      customer_name: customerName,
      customer_phone: normalizedPhone,
      customer_address: address || "Address pending — WhatsApp confirmation sent",
      service_type: mapServiceType(service_type),
      status: "pending",
      priority: mapPriority(urgency),
      notes: [
        `Source: ${source} | CallSid: ${vapi_call_id || "unknown"} | Caller: ${normalizedPhone}`,
        notes || "",
        call_duration_seconds ? `Call duration: ${call_duration_seconds}s` : "",
        call_recording_url ? `Recording: ${call_recording_url}` : "",
        callerIdNormalized && callerIdNormalized !== normalizedPhone
          ? `Caller ID: ${callerIdNormalized} (different from provided number)`
          : "",
        isExistingCustomer ? "⭐ Returning customer" : "🆕 New customer",
      ].filter(Boolean).join("\n"),
      latitude: 0,
      longitude: 0,
      company_id: resolvedCompanyId,
    };

    if (customerId) {
      leadData.customer_id = customerId;
    }

    const { data: newLead, error: leadError } = await supabase
      .from("leads")
      .insert(leadData)
      .select("id, customer_name, customer_phone, status")
      .single();

    if (leadError) {
      console.error("[receive-vapi-lead] Lead create error:", leadError);
      return new Response(JSON.stringify({
        success: false,
        error: "Failed to create lead",
        detail: leadError.message,
      }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[receive-vapi-lead] Lead created: ${newLead.id}`);

    await notifyCompanyOfLead(newLead.id, newLead.customer_name, mapServiceType(service_type));

    // --- Step 3: Queue WhatsApp confirmation ---
    let whatsappQueued = false;
    const shouldSendWhatsapp = trusted && whatsapp_consent !== false && 
      (call_duration_seconds === undefined || call_duration_seconds > 15);

    if (shouldSendWhatsapp && customerId) {
      try {
        const { error: notifError } = await supabase
          .from("notification_queue")
          .insert({
            customer_id: customerId,
            lead_id: newLead.id,
            notification_type: "lead_confirmation",
            channel: "whatsapp",
            recipient_phone: normalizedPhone,
            body: `Hi ${customerName.split(" ")[0]}! 👋 Thanks for calling 0800BeCool. ` +
              `We've received your ${mapServiceType(service_type).toLowerCase()} request. ` +
              `Could you please confirm your address so we can get someone to you as quickly as possible? ` +
              `Reply with your street address and suburb. 🏠`,
            variables: {
              customer_name: customerName,
              service_type: mapServiceType(service_type),
              lead_id: newLead.id,
            },
            status: "pending",
            scheduled_at: new Date().toISOString(),
            max_attempts: 5,
          });

        if (notifError) {
          console.error("[receive-vapi-lead] WhatsApp queue error:", notifError);
        } else {
          whatsappQueued = true;
          console.log("[receive-vapi-lead] WhatsApp confirmation queued");
        }
      } catch (e) {
        console.error("[receive-vapi-lead] WhatsApp queue exception:", e);
      }
    }

    const response = {
      success: true,
      lead_id: newLead.id,
      customer_id: customerId,
      customer_name: customerName,
      is_existing_customer: isExistingCustomer,
      whatsapp_queued: whatsappQueued,
      company_id: resolvedCompanyId,
      message: isExistingCustomer
        ? `Returning customer "${customerName}" — lead created and queued.`
        : `New customer "${customerName}" — created and lead queued.`,
    };

    console.log("[receive-vapi-lead] Success:", JSON.stringify(response));

    return new Response(JSON.stringify(trusted ? response : { success: true, lead_id: newLead.id }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error: any) {
    console.error("[receive-vapi-lead] Unhandled error:", error);
    return new Response(JSON.stringify({
      success: false,
      error: error.message || "Internal server error",
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
