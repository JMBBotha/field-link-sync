/**
 * Human-triggered share actions for Mandy cards.
 * Mandy never calls these. The card buttons do, after a tap.
 */
import { supabase } from "@/integrations/supabase/client";
import { publicQuoteUrl, getPublicAppOrigin } from "@/lib/publicAppUrl";
import { readSendReply } from "@/lib/quoteEmailSend";
import { sendInvoicesEmail } from "@/components/invoicing/BulkInvoiceEmailDialog";
import type { MandyShare } from "@/lib/mandy/assistantUi";

export function waDigits(phone: string | null | undefined): string | null {
  const raw = String(phone || "").replace(/[^\d+]/g, "");
  if (!raw) return null;
  let digits = raw.startsWith("+") ? raw.slice(1) : raw;
  if (digits.startsWith("0")) digits = `27${digits.slice(1)}`;
  return digits.length >= 10 ? digits : null;
}

export function clientShareUrl(share: MandyShare): string | null {
  if (share.kind === "quote" && share.publicToken) return publicQuoteUrl(share.publicToken);
  if (share.clientPath) return `${getPublicAppOrigin()}${share.clientPath.startsWith("/") ? share.clientPath : `/${share.clientPath}`}`;
  if (share.previewHref) return `${window.location.origin}${share.previewHref}`;
  return null;
}

export function mailtoHref(share: MandyShare, body: string, subject: string): string {
  const to = share.email || "";
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function whatsappHref(share: MandyShare, body: string): string {
  const digits = waDigits(share.phone);
  const text = encodeURIComponent(body);
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`;
}

export async function copyShareText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

export async function emailFromCard(share: MandyShare, body: string, subject: string): Promise<{ ok: boolean; message: string; fallback?: string }> {
  if (share.kind === "quote" && share.quoteId && share.email) {
    const { data, error } = await supabase.functions.invoke("send-quote-email", {
      body: {
        to: share.email,
        subject,
        quoteId: share.quoteId,
        customerId: share.customerId,
        quoteUrl: clientShareUrl(share),
        clientName: share.recipient,
        message: body,
      },
    });
    const reply = await readSendReply(data, error);
    if (reply.kind === "ok") return { ok: true, message: "Quote emailed." };
    if (reply.kind === "not_configured" || error) {
      return { ok: false, message: "Email settings need setup. Opening your mail app instead.", fallback: mailtoHref(share, body, subject) };
    }
    if (reply.kind === "recent") return { ok: true, message: `Already emailed to ${reply.sentTo}.` };
    return { ok: false, message: reply.kind === "failed" ? reply.reason : "Email was not sent.", fallback: mailtoHref(share, body, subject) };
  }

  if (share.kind === "invoice" && share.invoiceId && share.email) {
    try {
      const result = await sendInvoicesEmail({ ids: [share.invoiceId], to: share.email, mode: "send" });
      if (result.ok !== false) return { ok: true, message: "Invoice emailed." };
      return { ok: false, message: result.reason || "Invoice email needs setup.", fallback: mailtoHref(share, body, subject) };
    } catch {
      return { ok: false, message: "Invoice email needs setup. Opening your mail app instead.", fallback: mailtoHref(share, body, subject) };
    }
  }

  return { ok: false, message: share.email ? "Opening your mail app." : "No client email on file. Opening your mail app.", fallback: mailtoHref(share, body, subject) };
}
