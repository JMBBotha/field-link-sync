import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callerCanUseCompany } from "../_shared/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isWhatsAppConfigured, sendWhatsApp, toE164 } from "../_shared/whatsapp.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });




serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ ok: false, error: "Unauthorized" }, 401);

    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ ok: false, error: "Unauthorized" }, 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const userId = userData.user.id;
    const [{ data: isAdmin }, { data: isAgent }, { data: isDispatcher }] = await Promise.all([
      admin.rpc("has_role", { _user_id: userId, _role: "admin" }),
      admin.rpc("has_role", { _user_id: userId, _role: "field_agent" }),
      admin.rpc("has_role", { _user_id: userId, _role: "dispatcher" }),
    ]);
    if (!isAdmin && !isAgent && !isDispatcher) return json({ ok: false, error: "Forbidden" }, 403);

    const { quoteId, to, pdfBase64 } = await req.json();
    if (!to) return json({ ok: false, error: "Recipient number is required" }, 400);
    if (!/^\+?\d{9,15}$/.test(String(to).replace(/[\s()-]/g, ""))) {
      return json({ ok: false, error: "Enter a valid WhatsApp number" }, 400);
    }
    // The message is built from the saved quote of the sender's own company, never from request text.
    if (!quoteId || !/^[0-9a-f-]{36}$/i.test(String(quoteId))) {
      return json({ ok: false, error: "quoteId is required" }, 400);
    }
    const { data: quoteRow } = await admin
      .from("quotes")
      .select("id, company_id, quote_number, total, customer_id")
      .eq("id", quoteId)
      .maybeSingle();
    if (!quoteRow || !(await callerCanUseCompany(userId, quoteRow.company_id))) {
      return json({ ok: false, error: "Quote not found" }, 404);
    }
    const { data: custRow } = quoteRow.customer_id
      ? await admin.from("customers").select("name, first_name, company_name").eq("id", quoteRow.customer_id).maybeSingle()
      : { data: null };
    const quoteNumber = String(quoteRow.quote_number || "");
    const clientName = String(custRow?.first_name || custRow?.name || custRow?.company_name || "");
    const totalAmount = Number(quoteRow.total || 0);

    if (!isWhatsAppConfigured()) {
      return json({ ok: false, error: "WhatsApp is not configured (missing Twilio credentials)" }, 400);
    }

    // 1. Upload the PDF so Twilio can attach it as media.
    let mediaUrl: string | null = null;
    if (pdfBase64) {
      if (typeof pdfBase64 !== "string" || pdfBase64.length > 14_000_000) {
        return json({ ok: false, error: "The PDF is too large to send (10 MB limit)" }, 413);
      }
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
      } catch {
        return json({ ok: false, error: "The attachment is not a valid PDF" }, 400);
      }
      // %PDF header: only real PDFs go into storage.
      if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
        return json({ ok: false, error: "The attachment is not a valid PDF" }, 400);
      }
      const path = `${quoteRow.id}/${quoteNumber.replace(/[^A-Za-z0-9_-]/g, "_") || "quote"}-${Date.now()}.pdf`;
      const { error: upErr } = await admin.storage
        .from("quote-pdfs")
        .upload(path, bytes, { contentType: "application/pdf", upsert: true });
      if (upErr) {
        console.error("PDF upload failed", upErr);
      } else {
        // Private bucket: hand Twilio a time-limited signed URL (7 days).
        const { data: signed, error: signErr } = await admin.storage
          .from("quote-pdfs")
          .createSignedUrl(path, 60 * 60 * 24 * 7);
        if (signErr) console.error("Signed URL failed", signErr);
        mediaUrl = signed?.signedUrl ?? null;
      }
    }

    const amount = Number(totalAmount || 0).toLocaleString("en-ZA", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const body =
      `Hi ${clientName || "there"}, here is your quotation ${quoteNumber || ""}`.trim() +
      `.\nTotal: R ${amount} (incl. VAT).` +
      (mediaUrl ? "\nThe full quote is attached as a PDF." : "") +
      `\n\n0800-BE-COOL — AC Super Service`;

    const result = await sendWhatsApp({
      to: String(to),
      body,
      mediaUrls: mediaUrl ? [mediaUrl] : [],
    });

    await admin.from("whatsapp_messages").insert({
      direction: "outbound",
      environment: result.environment,
      provider_sid: result.sid ?? null,
      from_number: "system",
      to_number: toE164(String(to)),
      body,
      media_urls: mediaUrl ? [mediaUrl] : [],
      status: result.ok ? result.status ?? "queued" : "failed",
      error_message: result.error ?? null,
      raw: { quote_id: quoteId, quote_number: quoteNumber },
    });

    if (!result.ok) {
      return json({ ok: false, error: result.error || "WhatsApp send failed" }, result.httpStatus || 502);
    }

    return json({ ok: true, sid: result.sid, mediaUrl });

  } catch (err) {
    console.error("send-quote-whatsapp error", err);
    return json({ ok: false, error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});
