/**
 * Preview of the signature a quote or follow-up email will actually send.
 * Same person and company as send-quote-email: the signed-in sender, and that company's own record.
 * Designed logo and unit pictures use the app's own /email files so the preview does not depend on a remote host.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadDocumentCompanyProfile } from "@/hooks/useDocumentCompanyProfile";
import {
  renderSignatureHtml,
  signatureCompanyFromProfile,
  SIGNATURE_IMAGE_BASE,
  type SignatureCompany,
  type SignaturePerson,
} from "@/lib/emailSignature";

export function previewSignatureImageBase(): string {
  if (typeof window !== "undefined" && window.location?.origin) return `${window.location.origin}/email`;
  return SIGNATURE_IMAGE_BASE;
}

export function renderPreviewSignatureHtml(person?: SignaturePerson | null, company?: SignatureCompany | null): string {
  return renderSignatureHtml(person, previewSignatureImageBase(), company);
}

/** Loads the signed-in sender and company, then renders the same signature the send function uses. */
export async function loadSentSignatureHtml(): Promise<string> {
  try {
    const { data: auth } = await supabase.auth.getUser();
    const user = auth.user;
    if (!user?.id) return renderPreviewSignatureHtml(null, null);
    const { data: profile } = await (supabase as any)
      .from("profiles")
      .select("full_name, phone, job_title, signature_phone, signature_email, signature_enabled, company_id")
      .eq("id", user.id)
      .maybeSingle();
    const person: SignaturePerson | null = !profile || profile.signature_enabled === false || !profile.full_name
      ? null
      : {
        name: profile.full_name,
        title: profile.job_title?.trim() || null,
        phone: profile.signature_phone || profile.phone || null,
        email: profile.signature_email || user.email || null,
      };
    const company = signatureCompanyFromProfile(await loadDocumentCompanyProfile(profile?.company_id));
    return renderPreviewSignatureHtml(person, company);
  } catch {
    return renderPreviewSignatureHtml(null, null);
  }
}
