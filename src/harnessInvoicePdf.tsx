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
// ?font=arial: Johan's Mac has no Montserrat and prints Arial/Helvetica; the box has Montserrat installed, so force the real-world font for checks.
if (params.get("font") === "arial") { const st = document.createElement("style"); st.textContent = ".bd, .bd *{font-family:Arimo,Arial,Helvetica,sans-serif !important}"; document.head.appendChild(st); }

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

/** Q-2026-0074 shape (5 lines incl. two photo lines, 7.5% discount, Overview/Payment/Banking cards, tall unit cards after the totals). ?which=quote74 */
function Quote74Sample() {
  const terms = profileTermsInfo(profile)!;
  const photo = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="92" height="92"><rect x="4" y="22" width="84" height="40" rx="6" fill="#eef3f8" stroke="#9fb3c8"/></svg>');
  const line = (k: string, q: string, code: string, name: string, desc: string, rate: number, img?: string) => ({ key: k, quantity: q, code, name, description: desc, rate, total: rate * Number(q), imageUrl: img ?? null });
  // ?lines=N pads the quote with extra copies of the last line (sweeps the page-1 break point).
  const extraLines = Number(params.get("lines") || 0);
  const base = [
    line("1", "2", "MSE-12HFN8-E1A", "Midea Unicool E1A 12,000 BTU inverter midwall", "INVERTER 12000 BTU HEATPUMP MIDWALL - R32 - UNICOOL E1A", 6830.41, photo),
    line("2", "1", "INVEXT-36", "Midea 36,000 BTU inverter midwall", "INVERTER 36000 BTU HEATPUMP MIDWALL - R410A", 22376.32, photo),
    line("3", "2", "INST-B2B-12K", "Back-to-back installation, 12,000 BTU (labour and materials)", "Standard back-to-back installation per unit, labour and standard installation materials.", 3043.48),
    line("4", "1", "INST-B2B-36K", "Back-to-back installation, 36,000 BTU (labour and materials)", "Standard back-to-back installation per unit, labour and standard installation materials.", 3043.48),
    line("5", "1", "ELEC-ISO-DB-ALLOW", "Electrical point from DB board for the 36,000 BTU unit", "Dedicated electrical isolator point fed from the DB board, cable run up to 15 m.", 1304.35),
  ];
  const lines = [...base, ...Array.from({ length: extraLines }, (_, i) => line(`x${i}`, "1", "EXTRA", `Extra line ${i + 1}`, "Standard back-to-back installation per unit, labour and standard installation materials.", 1000))];
  return (
    <BrandDocument
      docType="quote" captureRoot="estimate" title="QUOTATION" number="Q-2026-0074"
      profile={profile} partyLabel="Prepared for" partyName="Walter Warner"
      partyLines={["27A Upper Bosman Street, Hoog-en-Droog, Paarl", "walterwarner140@gmail.com"]}
      meta={[["Quote No", "Q-2026-0074"], ["Date", "09 Dec 2026"], ["Valid until", "08 Jan 2027"]]}
      sections={[{ key: "a", lines }]}
      totals={[{ label: "Subtotal excl VAT", value: 46471.93 }, { label: "Discount (7.5%)", value: 3485.39, negative: true }, { label: "VAT 15%", value: 6447.98 }]}
      grandLabel="Quote total incl VAT" grandTotal={49434.52}
      afterTotals={<div style={{ marginTop: 24 }}>{[0, 1].map((i) => <div key={i} style={{ height: 230, border: "1px solid #d6e3f0", borderRadius: 8, marginBottom: 16, padding: 16 }}>Unit card {i + 1} (placeholder)</div>)}</div>}
      cards={[
        { title: "Overview", body: <p>Preliminary quote: supply and back-to-back installation of 2 x Midea 12,000 BTU and 1 x Midea 36,000 BTU wall-mounted inverter units, plus one electrical point from the DB board for the 36,000 BTU unit.</p> },
        { title: "Payment", body: <p>A 70% deposit is payable on acceptance; the balance is due on completion.</p> },
        { title: "Banking", body: <p>Massair CT (Pty) Ltd · FNB · Cheque account · 63226563591 · Branch 250 655. Reference: quote number.</p> },
      ]}
      fullTermsPage={
        <QuoteTermsPage companyName={terms.companyName} bankName={terms.bankName} accountName={terms.accountName}
          accountNumber={terms.accountNumber} branchCode={terms.branchCode} accountType={terms.accountType}
          quoteNumber="Q-2026-0074" rowFlow />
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
          docType: which.startsWith("quote") ? "Quote" : "Invoice", docNumber: which.startsWith("quote") ? "Q-2026-0100" : inv.number, companyName: "", customerName: inv.name, customerAddress: inv.address,
          customerEmail: inv.email, issueDate: inv.issue, dueDate: inv.due,
          lineItems: inv.items.map((i: any) => ({ description: i.description, quantity: i.quantity, rate: i.unit_price, amount: i.amount })),
          subtotal: inv.subtotal, taxRate: 15, taxAmount: inv.tax, total: inv.total, notes: inv.notes || undefined,
          captureSelector: which.startsWith("quote") ? '[data-pdf-capture-root="estimate"]' : '[data-pdf-capture-root="invoice"]', termsCompany: profileTermsInfo(profile),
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
      {which === "quote74" ? <Quote74Sample /> : which === "quote" ? <QuoteSample /> : <InvoiceDocument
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
