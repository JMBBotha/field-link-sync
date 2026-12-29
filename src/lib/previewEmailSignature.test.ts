import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { renderSignatureHtml, signatureCompanyFromProfile } from "@/lib/emailSignature";
import { renderPreviewSignatureHtml } from "@/lib/previewEmailSignature";

describe("follow-up signature preview", () => {
  it("uses the same signature HTML as a quote email, with local pictures for the preview", () => {
    const person = { name: "Johan Botha", email: "johan@0800becool.co.za" };
    const company = signatureCompanyFromProfile({
      legal_name: "Massair CT (Pty) Ltd",
      trading_name: "0800-BE-COOL",
      whatsapp: null,
      phone: "(021) 802-2889",
      email: "info@0800becool.co.za",
      website: "www.0800becool.co.za",
      vat_number: "4630313080",
    });
    const sent = renderSignatureHtml(person, undefined, company);
    const preview = renderPreviewSignatureHtml(person, company);
    const origin = window.location.origin;
    expect(preview.replaceAll(`${origin}/email/`, "https://field-link-sync.lovable.app/email/")).toBe(sent);
    expect(preview).toContain("logo-block-shadow.png");
    expect(preview).toContain("units-pair5.png");
    expect(preview).toContain("Johan Botha");
    expect(preview).toContain("WhatsApp/Cell:");
    expect(preview).toContain("069 683 8624");
    expect(preview).not.toContain("082 000 0000");
    expect(preview).not.toContain("Director");
    expect(preview).not.toContain("Cell: 082");
    expect(readFileSync("supabase/functions/send-open-lead-followup/index.ts", "utf8")).toContain("renderSignatureHtml(sender, undefined, company)");
    expect(readFileSync("supabase/functions/send-quote-email/index.ts", "utf8")).toContain("renderSignatureHtml(sender, undefined, brand.sig)");
  });
});
