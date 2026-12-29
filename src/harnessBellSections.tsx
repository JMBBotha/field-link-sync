import { Bell } from "lucide-react";
import "./index.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import NotificationsList from "@/components/notifications/NotificationsList";
import { applyPatch, reopenPatch, resolvePatch, splitOpenHandled } from "@/components/notifications/notificationResolve";

// Demo data only (harness, not live). Modelled on Johan's real open bells, names changed to demo clients.
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
let i = 0;
const b = (type: string, title: string, body: string, m: number, metadata: any = {}, extra: any = {}) =>
  ({ id: "d" + ++i, type, title, body, read: m % 3 === 0, related_id: "r" + i, created_at: ago(m), metadata, ...extra });
const seed: any[] = [
  b("bot_proposal", "WALDA needs your OK", "Record supplier payment: Fourways Air Conditioning R12,480.00", 25),
  b("bot_proposal", "WALDA needs your OK", "Match EFT to invoice 0010031: Cape Estates R38,210.00", 140),
  b("bot_proposal", "WALDA needs your OK", "Log expense: Swedespeed Auto R19,458.58 (Volvo service)", 1500),
  b("new_lead", "New Lead", "Adele · General Inquiry: caller left a message for Johan", 40),
  b("sales_nudge", "Hot lead waiting", "Demo Caller B: nobody has called yet", 180, { entity: "lead" }),
  b("call_logged", "Call Logged — Quote Request", "Ric Demo · +27… · Sales · New caller\nWants: quote for 3 bedroom units", 260),
  b("no_agents_available", "No agents available for lead", "Malona Demo - New Quote", 1300),
  b("sales_nudge", "Quote not opened", "Johan Demo sent, not viewed", 50, { entity: "quote", stage: "sent" }),
  b("sales_nudge", "Quote follow-up call", "Noel Demo Family Trust: follow-up call", 320, { entity: "quote", stage: "followup" }),
  b("sales_nudge", "Quote follow-up call", "Walter Demo: follow-up call", 330, { entity: "quote", stage: "followup" }),
  b("quote_status_change", "Quote Viewed", "Quote Q-DEMO-0078 was viewed", 420),
  b("sales_nudge", "Quote stalled", "Marina Demo: no reply for 7 days", 2900, { entity: "quote" }),
  b("quote_status_change", "Quote Sent", "Quote Q-DEMO-0075 has been sent", 3100),
  b("invoice_ready_to_send", "Invoice INV-DEMO-041 ready to send", "Deposit invoice for Hennie Demo", 60),
  b("sales_nudge", "Invoice due today", "Built Demo Construction: deposit due today", 200, { entity: "invoice" }),
  b("sales_nudge", "Call about overdue invoice", "Noel Demo Family Trust: final invoice 9 days overdue", 800, { entity: "invoice" }),
  b("sales_nudge", "Invoice due soon", "Cape Demo Estates: due in 3 days", 1600, { entity: "invoice" }),
  b("job_watchdog", "Late: tech not checked in", "Late: \"Technical Service Call — Adele\" – no technician checked in 30 min after the booked start.", 90),
  b("job_schedule", "Job Rescheduled", "Noel Demo Family Trust - 19 Dec 2026 at 11:30 with Almari", 500),
  b("job_schedule", "Job Scheduled", "Marina Demo - 18 Dec 2026 at 08:00", 1700),
  b("assignment_created", "New Job Assignment", "You have been assigned to: Installation — Mark Demo", 2000),
  b("unit_content_draft", "Unit card to approve: MSE-18HFN8-E1A", "Midea UniCool E1A 18k", 700),
  b("special_ending", "Special ends 31 Dec", "Samsung WindFree 12k special", 2200),
  b("network_applicant", "New technician application", "Demo Applicant asked to join", 2600),
  b("new_lead", "New Lead", "Demo Client D · Service", 5000, {}, { resolved_at: ago(60), resolution: "handled", resolution_note: "Booked for Thursday" }),
  b("sales_nudge", "Quote follow-up call", "Demo Client C: follow-up call", 3000, { entity: "quote" }, { resolved_at: ago(20), resolution: "auto", resolution_note: "Auto-closed: invoice paid" }),
];
const full = new URLSearchParams(location.search).get("full") === "1";
function App() {
  const [list, setList] = useState(seed);
  const { open, handled } = splitOpenHandled(list);
  const props = {
    notifications: open, handled, role: "admin" as const,
    onResolve: (ids: string[], r: "handled" | "dismissed", note?: string) => setList((p) => applyPatch(p, ids, resolvePatch(r, note, "demo"))),
    onReopen: (id: string) => setList((p) => applyPatch(p, [id], reopenPatch())),
    onMarkAsRead: () => {}, onMarkAllRead: () => {}, onClose: () => {},
  };
  if (full) return (
    <div className="mx-auto w-full max-w-2xl p-2 sm:p-4 bg-background min-h-screen">
      <div className="overflow-hidden rounded-xl border bg-popover shadow-sm"><NotificationsList fullPage {...props} /></div>
    </div>
  );
  return (
    <div className="min-h-screen bg-slate-700">
      <div className="flex justify-end bg-slate-800 px-3 py-2 text-white text-sm">Field Lynk · <Bell className="inline-block h-4 w-4 ml-1 align-[-0.125em]" strokeWidth={1.5} aria-hidden="true" /></div>
      <div data-testid="demo-panel" style={{ width: "min(24rem, calc(100vw - 1rem))", marginLeft: "auto", marginRight: 8, marginTop: 4 }}
        className="rounded-md border bg-popover shadow-md overflow-hidden">
        <NotificationsList {...props} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<BrowserRouter><App /></BrowserRouter>);
