// Dev-only harness: renders InvoiceDocument and builds the real invoice PDF (same options as the PDF button).
// Sample or read-only copied figures only. Not a live invoice and never writes anything.
import "./index.css";
import "./components/v8/v8.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import InvoiceDocument from "@/components/invoicing/InvoiceDocument";
import BrandDocument from "@/components/documents/BrandDocument";
import QuoteTermsPage from "@/components/quoting/QuoteTermsPage";
import { profileTermsInfo, type CompanyProfile } from "@/lib/companyProfiles";
import { invoiceStamps } from "@/lib/invoiceStamps";
import { generateDocumentPdfBlob } from "@/lib/documentPdf";

const params = new URLSearchParams(location.search);
const which = params.get("inv") || "0010028";

const profile = {
  id: "p", company_id: "c", legal_name: "Massair CT (Pty) Ltd", trading_name: "0800-BE-COOL", vat_number: "4630313080",
  phone: "(021) 802 2889", email: "info@0800becool.co.za", website: "www.0800becool.co.za", whatsapp: null,
  address_lines: ["9A Cabernet Road", "Blackheath", "Cape Town", "7580"], bank_name: "FNB", account_name: "Massair CT (Pty) Ltd",
  account_number: "63226563591", branch_code: "250 655", account_type: "Cheque", terms_text: null, invoice_prefix: "",
  use_shared_sequence: false, is_default: true, archived_at: null, document_style: "light", logo_url: null,
} as unknown as CompanyProfile;

const room = (name: string, d: string, a: number, label: string) => ({ line_name: name, description: d, quantity: 1, unit_price: a, amount: a, room_label: label });
const INVOICES: Record<string, any> = {
  "0010028": {
    number: "0010028", status: "partially_paid", issue: "2026-12-04", due: "2026-12-11", sent_at: "2026-12-05T08:00:00Z",
    name: "Noel Otto Family Trust", address: "PO Box 296, Hyper by the Sea, 4053", email: "Tracyw@powergroup.co.za",
    subtotal: 115193.48, tax: 17279.02, total: 132472.5, paid: 92730.75, dep: 92730.75,
    notes: "Quote Q-2026-0069: total R 132472.50 incl VAT. 70% deposit R 92730.75 due now; balance R 39741.75 on completion.\n\nUnits supplied (supplier delivery note FWA-PSS243444, 3 Dec 2026):\n- Main Lounge: Samsung WindFree 4-way cassette 48K 14 kW, indoor AC140RN4DKG, outdoor AC140RXADKG, grille PC4NUFMAN, remote AR-EH03E.\n- Main Bedroom: Samsung WindFree 4-way cassette 36K 10 kW single phase, indoor AC100RN4DKG, outdoor AC100RXADKG, grille PC4NUFMAN, remote AR-EH03E.\n- Midwalls: Unicool Ocean 24K (indoor MSE-24HFN8-A1O, outdoor MOX4-24HFN8-A1O) and 12K (indoor MSE-12HFN8-A1O, outdoor MOX1-12HFN8-A1O) are on the same order; no quantity is shown for them on this note.",
    items: [
      room("Samsung WindFree 4-Way Cassette 48K 14kW (AC140RN4DKG / AC140RXADKG) + PC4NUFMAN grille + AR-EH03E remote", "Samsung WindFree 4-Way Cassette 48K 14kW (AC140RN4DKG / AC140RXADKG) + PC4NUFMAN grille + AR-EH03E remote, including installation", 41076.7, "Main Lounge"),
      room("Samsung WindFree 4-Way Cassette 36K 10kW 1PH (AC100RN4DKG / AC100RXADKG) + PC4NUFMAN grille + AR-EH03E remote", "Samsung WindFree 4-Way Cassette 36K 10kW 1PH (AC100RN4DKG / AC100RXADKG) + PC4NUFMAN grille + AR-EH03E remote, including installation", 35815.95, "Main Bedroom"),
      room("Midea Unicool Ocean 24K INV MW (MSE-24HFN8-A1O)", "Unicool Ocean 24,000 BTU Inverter Heat Pump Midwall — R32, Hyper Grapfins coastal fin (MOX4-24HFN8-A1O), including installation", 20940.64, "Alternative Area 1 — 24,000 BTU"),
      room("Midea Unicool Ocean 12K INV MW (MSE-12HFN8-A1O)", "Unicool Ocean 12,000 BTU Inverter Heat Pump Midwall — R32, Hyper Grapfins coastal fin (MOX1-12HFN8-A1O), including installation", 13350.1, "Alternative Area 2 — 12,000 BTU (Unit 1)"),
      room("Midea Unicool Ocean 12K INV MW (MSE-12HFN8-A1O)", "Unicool Ocean 12,000 BTU Inverter Heat Pump Midwall — R32, Hyper Grapfins coastal fin (MOX1-12HFN8-A1O), including installation", 4010.09, "Alternative Area 3 — 12,000 BTU (Unit 2)"),
    ],
  },
  short: {
    number: "0010001", status: "sent", issue: "2026-12-04", due: "2026-12-05", sent_at: "2026-12-04T08:00:00Z",
    name: "Sample Client", address: "1 Sample Road, Cape Town", email: "client@example.com",
    subtotal: 680, tax: 102, total: 782, paid: 0, dep: null, notes: "",
    items: [{ line_name: "Call-out fee", description: "Technician visit", quantity: 1, unit_price: 680, amount: 680, room_label: null }],
  },
  long: {
    number: "0010002", status: "sent", issue: "2026-12-04", due: "2026-12-11", sent_at: "2026-12-04T08:00:00Z",
    name: "Sample Client", address: "1 Sample Road, Cape Town", email: "client@example.com",
    subtotal: 15 * 5000, tax: 15 * 750, total: 15 * 5750, paid: 0, dep: null, notes: "",
    items: Array.from({ length: 15 }, (_, i) => ({ line_name: `Split unit ${i + 1}`, description: "Supply and install, including pipework and commissioning", quantity: 1, unit_price: 5000, amount: 5000, room_label: `Room ${i + 1}` })),
  },
};

// Sweep knobs: ?items=N repeats the first line N times, ?extra=N adds N lines to the notes.

function QuoteSample() {
  const terms = profileTermsInfo(profile)!;
  return (
    <BrandDocument
      docType="quote" captureRoot="estimate" closingPage title="QUOTATION" number="Q-2026-0100"
      profile={profile} partyLabel="Prepared for" partyName="Sample Client"
      partyLines={["1 Sample Road, Cape Town", "client@example.com"]}
      meta={[["Quote No", "Q-2026-0100"], ["Date", "4 Dec 2026"]]}
      sections={[{ key: "a", title: "Lounge", subtotal: 15000, lines: [{ key: "1", quantity: "1", name: "Samsung 18000 BTU midwall", description: "Supply and install, including pipework", rate: 15000, total: 15000 }] }]}
      totals={[{ label: "Subtotal excl VAT", value: 15000 }, { label: "VAT 15%", value: 2250 }]}
      grandLabel="Quote total incl VAT" grandTotal={17250}
      cards={[{ title: "Payment", body: <p>70% deposit on acceptance, balance on completion.</p> }, { title: "Banking", body: <p>FNB · 63226563591 · Reference Q-2026-0100</p> }]}
      fullTermsPage={
        <QuoteTermsPage companyName={terms.companyName} bankName={terms.bankName} accountName={terms.accountName}
          accountNumber={terms.accountNumber} branchCode={terms.branchCode} accountType={terms.accountType}
          quoteNumber="Q-2026-0100" rowFlow />
      }
    />
  );
}

function variant() {
  const base = INVOICES[which.startsWith("sweep") ? "0010028" : which] || INVOICES.short;
  const n = Number(params.get("items") || 0), extra = Number(params.get("extra") || 0);
  if (!n && !extra) return base;
  const items = n ? Array.from({ length: n }, (_, i) => ({ ...base.items[i % base.items.length], room_label: `Room ${i + 1}` })) : base.items;
  const notes = (base.notes || "") + Array.from({ length: extra }, (_, i) => `\n- Extra note line ${i + 1} about the units supplied and the install on site.`).join("");
  return { ...base, items, notes };
}

function Page() {
  const inv = variant();
  const [status, setStatus] = useState("building");
  useEffect(() => {
    const t = window.setTimeout(async () => {
      try {
        const blob = await generateDocumentPdfBlob({
          docType: which === "quote" ? "Quote" : "Invoice", docNumber: which === "quote" ? "Q-2026-0100" : inv.number, companyName: "", customerName: inv.name, customerAddress: inv.address,
          customerEmail: inv.email, issueDate: inv.issue, dueDate: inv.due,
          lineItems: inv.items.map((i: any) => ({ description: i.description, quantity: i.quantity, rate: i.unit_price, amount: i.amount })),
          subtotal: inv.subtotal, taxRate: 15, taxAmount: inv.tax, total: inv.total, notes: inv.notes || undefined,
          captureSelector: which === 'quote' ? '[data-pdf-capture-root="estimate"]' : '[data-pdf-capture-root="invoice"]', termsCompany: profileTermsInfo(profile),
        });
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        (window as any).__pdfB64 = btoa(s);
        setStatus("done");
      } catch (e) { (window as any).__pdfErr = String(e); setStatus("error"); }
    }, 1500);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div data-status={status} style={{ maxWidth: 820, margin: "0 auto", padding: 8 }}>
      {which === "quote" ? <QuoteSample /> : <InvoiceDocument
        invoiceNumber={inv.number} status={inv.status} issueDate={inv.issue} dueDate={inv.due}
        customerName={inv.name} customerAddress={inv.address} customerEmail={inv.email}
        items={inv.items} subtotal={inv.subtotal} taxRate={15} taxAmount={inv.tax} grandTotal={inv.total}
        amountPaid={inv.paid} notes={inv.notes} profile={profile} termsCompany={profileTermsInfo(profile)}
        depositAmount={inv.dep} depositType={inv.dep ? "percent" : null} depositValue={inv.dep ? 70 : null}
        stamps={invoiceStamps({ status: inv.status, sent_at: inv.sent_at, grand_total: inv.total, deposit_amount: inv.dep } as any,
          inv.paid ? [{ amount: inv.paid, status: "paid", payment_date: "2026-11-26", created_at: "2026-11-26T08:00:00Z" } as any] : [], 0)}
      /> }
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
