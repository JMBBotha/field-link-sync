import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { renderSignatureHtml } from "@/lib/emailSignature";
import { renderPreviewSignatureHtml } from "@/lib/previewEmailSignature";

describe("follow-up signature preview", () => {
  it("uses the same signature HTML as a quote email, with local pictures for the preview", () => {
    const person = { name: "Johan Botha", title: "Director", phone: "082 000 0000", email: "johan@0800becool.co.za" };
    const sent = renderSignatureHtml(person);
    const preview = renderPreviewSignatureHtml(person);
    const origin = window.location.origin;
    expect(preview.replaceAll(`${origin}/email/`, "https://field-link-sync.lovable.app/email/")).toBe(sent);
    expect(preview).toContain("logo-block-shadow.png");
    expect(preview).toContain("units-pair5.png");
    expect(preview).toContain("Johan Botha");
    expect(readFileSync("supabase/functions/send-open-lead-followup/index.ts", "utf8")).toContain("renderSignatureHtml(sender, undefined, company)");
    expect(readFileSync("supabase/functions/send-quote-email/index.ts", "utf8")).toContain("renderSignatureHtml(sender, undefined, brand.sig)");
  });
});
