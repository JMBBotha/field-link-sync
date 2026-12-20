// Sends one reviewed Open leads follow-up. Nothing is sent until the app calls this after Send.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireUser, callerCanUseCompany } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json();
    if (body?.reviewed !== true) return json(400, { error: "Review the draft and press Send" });
    const to = String(body?.to || "").trim();
    const subject = String(body?.subject || "").trim();
    const text = String(body?.body || "").trim();
    const quoteId = String(body?.quoteId || "");
    if (!to || !subject || !text || !quoteId) return json(400, { error: "Missing follow-up draft" });
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: quote } = await sb.from("quotes").select("id, company_id").eq("id", quoteId).maybeSingle();
    if (!quote || !(await callerCanUseCompany(auth.userId, quote.company_id, auth.roles))) return json(404, { error: "Quote not found" });
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return json(400, { error: "Email is not configured" });
    const mailbox = Deno.env.get("QUOTES_FROM_EMAIL") || "wcquotes@0800becool.co.za";
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `0800-BE-COOL <${mailbox}>`,
        to: [to],
        subject,
        text,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${esc(text).replace(/\n/g, "<br>")}</div>`,
      }),
    });
    if (!sent.ok) return json(502, { error: "Email provider rejected the send" });
    return json(200, { success: true, sentTo: to });
  } catch (error) {
    return json(500, { error: error instanceof Error ? error.message : "Could not send" });
  }
});
