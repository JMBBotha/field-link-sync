import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state: { inv: any; pe: any } = { inv: null, pe: null };
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: table === "pay_expect_invoice" ? state.pe : table === "customers" ? null : state.inv }) };
    return q;
  };
  return { supabase: { from: (t: string) => chain(t), rpc: vi.fn(async () => ({ data: {}, error: null })) } };
});
import FinalInvoiceSendDialog, { paymentReminderWhatsAppUrl, paymentReminderWhatsAppText } from "@/components/invoicing/FinalInvoiceSendDialog";

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const plus = (n: number) => { const d = new Date(`${today}T12:00:00+02:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }); };
const invoice = { id: "inv1", invoice_number: "0010036", customer_name: "Walter Warner", customer_email: "walter@example.com", customer_phone: null, sent_channel: "whatsapp" };

function mount(props: any = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><FinalInvoiceSendDialog reminder invoice={invoice} balance={11282.79} {...props} /></QueryClientProvider>);
}

beforeEach(() => { state.inv = null; state.pe = null; });

describe("Job Flow / invoice page Send reminder", () => {
  it("sent today by WhatsApp with a future expected date: no Send reminder button, calm status instead", async () => {
    state.inv = { status: "sent", grand_total: 11282.79, due_date: plus(7), due_date_source: "terms", sent_at: new Date().toISOString(), sent_channel: "whatsapp" };
    state.pe = { expected_on: plus(3) };
    mount();
    const calm = await screen.findByTestId("reminder-not-due");
    expect(calm).toHaveTextContent("Expected");
    expect(screen.queryByTestId("send-final-invoice")).toBeNull();
  });

  it("expected date passed: Send reminder shows; modal offers WhatsApp first, email, and Not now", async () => {
    state.inv = { status: "sent", grand_total: 11282.79, due_date: plus(4), due_date_source: "terms", sent_at: `${plus(-5)}T08:00:00+02:00`, sent_channel: "whatsapp" };
    state.pe = { expected_on: plus(-1) };
    mount();
    const btn = await screen.findByTestId("send-final-invoice");
    expect(btn).toHaveTextContent("Send reminder");
    fireEvent.click(btn);
    const wa = await screen.findByTestId("reminder-whatsapp-primary");
    expect(wa.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(wa.getAttribute("href")!)).toContain("friendly reminder");
    expect(screen.getByTestId("final-email-preview")).toBeInTheDocument();
    expect(screen.getByText("I sent it another way, record it")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reminder-not-now"));
    await waitFor(() => expect(screen.queryByTestId("reminder-not-now")).toBeNull());
  });

  it("no expected date, due date passed, sent by email: reminder shows, email stays primary, WhatsApp only with a phone", async () => {
    state.inv = { status: "sent", grand_total: 5000, due_date: plus(-2), due_date_source: "terms", sent_at: `${plus(-9)}T08:00:00+02:00`, sent_channel: "email" };
    mount();
    fireEvent.click(await screen.findByTestId("send-final-invoice"));
    await screen.findByTestId("reminder-not-now");
    expect(screen.queryByTestId("reminder-whatsapp-primary")).toBeNull();
    expect(screen.queryByTestId("final-open-whatsapp")).toBeNull();
  });

  it("WhatsApp reminder link uses the client number and reminder wording", () => {
    const u = paymentReminderWhatsAppUrl({ invoice_number: "0010036", customer_name: "Walter", customer_phone: "082 600 5644" }, 11282.79, false)!;
    expect(u.startsWith("https://wa.me/27826005644?text=")).toBe(true);
    expect(decodeURIComponent(u)).not.toContain("deposit");
    expect(paymentReminderWhatsAppUrl({ customer_phone: "" }, 1, false)).toBeNull();
    expect(paymentReminderWhatsAppUrl({ customer_phone: "" }, 1, true)).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(paymentReminderWhatsAppText({ invoice_number: "0010036" }, 100)).toContain("0010036");
  });

  it("sending the final invoice (deposit case) is unchanged: button shows even when not overdue", async () => {
    state.inv = { status: "partially_paid", grand_total: 5000, due_date: plus(5), sent_at: new Date().toISOString() };
    mount({ reminder: false });
    expect(await screen.findByTestId("send-final-invoice")).toHaveTextContent("Send final invoice");
  });
});
