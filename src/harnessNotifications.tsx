import "./index.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import NotificationsList from "@/components/notifications/NotificationsList";
import { applyPatch, reopenPatch, resolvePatch, splitOpenHandled } from "@/components/notifications/notificationResolve";

// Demo data only (harness, not live). Times relative to now.
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const seed: any[] = [
  { id: "1", type: "new_lead", title: "New Lead", body: "Demo Caller · General Inquiry: wants a quote for two bedroom units", read: false, related_id: "l1", created_at: ago(40), metadata: {} },
  { id: "2", type: "sales_nudge", title: "Quote follow-up call", body: "Demo Client A: follow-up call", read: false, related_id: "q1", created_at: ago(300), metadata: { entity: "quote", stage: "followup" } },
  { id: "3", type: "sales_nudge", title: "Hot lead waiting", body: "Demo Client B: nobody has called yet", read: false, related_id: "l2", created_at: ago(900), metadata: { entity: "lead" } },
  { id: "4", type: "quote_status_change", title: "Quote Viewed", body: "Quote Q-DEMO-0012 was viewed", read: true, related_id: "q2", created_at: ago(1600), metadata: {} },
  { id: "5", type: "sales_nudge", title: "Quote follow-up call", body: "Demo Client C: follow-up call", read: false, related_id: "q3", created_at: ago(3000), metadata: { entity: "quote" }, resolved_at: ago(20), resolution: "auto", resolution_note: "Auto-closed: invoice paid" },
  { id: "6", type: "new_lead", title: "New Lead", body: "Demo Client D · Service", read: true, related_id: "l3", created_at: ago(5000), metadata: {}, resolved_at: ago(60), resolution: "handled", resolution_note: "Booked for Thursday" },
  { id: "7", type: "sales_nudge", title: "Quote not opened", body: "Demo Client E sent, not viewed", read: true, related_id: "q4", created_at: ago(7000), metadata: { entity: "quote" }, resolved_at: ago(90), resolution: "dismissed", resolution_note: null },
];
function App() {
  const [list, setList] = useState(seed);
  const { open, handled } = splitOpenHandled(list);
  return (
    <div style={{ width: 390, margin: "8px auto", border: "1px solid #ddd", borderRadius: 12, overflow: "hidden" }} className="bg-popover">
      <NotificationsList notifications={open} handled={handled} role="admin"
        onResolve={(ids, r, note) => setList((p) => applyPatch(p, ids, resolvePatch(r, note, "demo")))}
        onReopen={(id) => setList((p) => applyPatch(p, [id], reopenPatch()))}
        onMarkAsRead={() => {}} onMarkAllRead={() => {}} onClose={() => {}} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<BrowserRouter><App /></BrowserRouter>);
