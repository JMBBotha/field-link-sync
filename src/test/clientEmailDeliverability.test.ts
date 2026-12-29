import { describe, it, expect } from "vitest";
import {
  asciiEmailSubject, cleanClientEmailHtml, cleanClientEmailText, cleanClientEmailPayload,
} from "../../supabase/functions/_shared/clientEmailDeliverability";
import { renderSignatureHtml, renderSignatureText } from "@/lib/emailSignature";

// The HTML of the test invoice that Xneelo put in spam on 29 Dec 2026 (shortened to the parts that matter).
const SPAM_INVOICE_HTML = '<html><body><table><tr><td style="background-color:#F7941D;height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>'
  + '<tr><td colspan="3" style="padding:8px 12px;font-size:14px;color:#6b7280;">See attached details</td></tr></table>'
  + '<p>View all your quotes, invoices and payments: <a href="https://field-link-sync.lovable.app/customer/x" style="color:#0B4FA8;font-weight:700;">Your account</a></p>'
  + '<div style="font-size:13px;color:#0b4fa8;">Tel: <a href="tel:+27218022889"> (021) 802-2889</a> &nbsp;|&nbsp; WhatsApp/Cell: <a href="https://wa.me/27696838624">069 683 8624</a></div>'
  + '</body></html>';

const isAscii = (s: string) => [...s].every((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) <= 0x7e);

describe("client email subjects stay plain ASCII", () => {
  it("turns the em dash in the invoice subject into a hyphen", () => {
    const s = asciiEmailSubject("Invoice TEST-PORTAL from Massair CT (Pty) Ltd \u2014 R 1 150,00 due");
    expect(s).toBe("Invoice TEST-PORTAL from Massair CT (Pty) Ltd - R 1 150,00 due");
    expect(isAscii(s)).toBe(true);
  });
  it("uses plain spaces in amounts and drops other non-ASCII characters", () => {
    const s = asciiEmailSubject("Invoice 0010045 \u2013 R\u00a01\u202f150,00 due \u201cquote\u201d\u2026");
    expect(s).toBe('Invoice 0010045 - R 1 150,00 due "quote"...');
    expect(isAscii(s)).toBe(true);
  });
  it("leaves an ASCII subject unchanged", () => {
    expect(asciiEmailSubject("Your quote from Massair CT (Pty) Ltd [Ref: Q-0012]")).toBe("Your quote from Massair CT (Pty) Ltd [Ref: Q-0012]");
  });
});

describe("client email HTML clean-up", () => {
  const out = cleanClientEmailHtml(SPAM_INVOICE_HTML);
  it("removes the font-size:0 divider but keeps the coloured bar", () => {
    expect(out).not.toMatch(/font-size:\s*0\s*[;"]/);
    expect(out).not.toMatch(/line-height:\s*0\s*[;"]/);
    expect(out).toContain("background-color:#F7941D;height:6px;font-size:6px;line-height:6px;");
  });
  it("removes wa.me links and the WhatsApp wording, keeping the office Tel link", () => {
    expect(out).not.toContain("wa.me");
    expect(out).not.toMatch(/whatsapp/i);
    expect(out).toContain('href="tel:+27218022889"');
    expect(out).not.toContain("|&nbsp;");
  });
  it("points 'See attached details' to the online invoice", () => {
    expect(out).not.toContain("See attached details");
    expect(out).toContain('Open "Your account" below to see it.');
  });
  it("points to the invoice button when the email has one", () => {
    const h = cleanClientEmailHtml('<td>See attached details</td><a>View &amp; Pay Your Invoice</a>');
    expect(h).toContain("View &amp; Pay Your Invoice\" link below");
  });
  it("keeps the Your account line and does not add t/a or Nationwide", () => {
    expect(out).toContain(">Your account</a>");
    expect(out).not.toMatch(/t\/a|Nationwide/i);
  });
  it("cleans the plain-text part too", () => {
    const t = cleanClientEmailText("ItemQtyAmountSee attached details\nTel: (021) 802-2889 tel:+27218022889  |  WhatsApp/Cell: 069 683 8624 https://wa.me/27696838624\n");
    expect(t).not.toContain("wa.me");
    expect(t).not.toMatch(/whatsapp/i);
    expect(t).toContain("Tel: (021) 802-2889");
    expect(t).toContain("online invoice");
  });
  it("cleans a whole Resend payload and keeps Reply-To and sender", () => {
    const p = cleanClientEmailPayload({
      from: "0800-BE-COOL <wcquotes@0800becool.co.za>", reply_to: "johan@0800becool.co.za",
      subject: "Invoice TEST \u2014 R 1 150,00 due", html: SPAM_INVOICE_HTML,
    });
    expect(p.reply_to).toBe("johan@0800becool.co.za");
    expect(p.from).toBe("0800-BE-COOL <wcquotes@0800becool.co.za>");
    expect(isAscii(p.subject)).toBe(true);
    expect(p.html).not.toContain("wa.me");
  });
});

describe("email signature contact line", () => {
  it("has no WhatsApp link and shows the office number and johan@", () => {
    for (const html of [renderSignatureHtml(null), renderSignatureHtml({ name: "Johan Botha", email: "johan@0800becool.co.za" })]) {
      expect(html).not.toContain("wa.me");
      expect(html).not.toMatch(/whatsapp/i);
      expect(html).toContain('href="tel:+27218022889"');
      expect(html).toContain("mailto:johan@0800becool.co.za");
    }
    const text = renderSignatureText(null);
    expect(text).not.toMatch(/whatsapp/i);
    expect(text).toContain("johan@0800becool.co.za");
  });
});
