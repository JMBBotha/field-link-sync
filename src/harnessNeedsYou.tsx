/** Screenshot harness only (sample data, no database). Not linked from the app. */
import "./index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { NeedsYouQueue } from "@/components/v8/roleHome/NeedsYouQueue";
import { deriveNeedsYou } from "@/lib/needsYou";
import { showUndo } from "@/lib/undoableAction";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import type { DueRow } from "@/lib/invoiceDue";

const due = (o: Partial<DueRow>): DueRow => ({
  invoice_id: "i1", invoice_number: "INV-DEMO-031", customer_id: null, customer_name: "Sample Client A", customer_email: null,
  amount_due: 18400, due: "2026-12-20", days: 9, step: "plus7", rep_id: null,
  followup_id: "f1", followup_status: "pending", followup_step: "plus7", followup_subject: null, followup_message: null, ...o,
});

const items = deriveNeedsYou({
  revisions: [{ id: "r1", quote_id: "q1", total: 46500, original_total: 42000, quote_number: "Q-DEMO-012", customer_name: "Sample Client B" }],
  requests: [{ id: "a", job_id: "j1", customer_name: "Sample Client C", as_quoted: true, technician_name: "Sample Tech" }],
  due: [due({}), due({ invoice_id: "i2", invoice_number: "INV-DEMO-027", customer_name: "Sample Client D", amount_due: 6250, days: 4, step: "plus3", followup_id: null, followup_status: null })],
  isOwner: true,
});

function UndoDemo() {
  const [archived, setArchived] = useState(false);
  return (
    <section className="rh-card" style={{ background: "rgba(255,255,255,.7)", borderRadius: 19, padding: 18, marginTop: 18 }} data-testid="undo-demo">
      <div className="rh-head"><h2>Clients</h2></div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", paddingTop: 8 }}>
        <span style={{ flex: 1, fontWeight: 600, color: "#1d3a54" }}>Sample Client E {archived && <em style={{ fontWeight: 400, color: "#9A3412" }}>· Archived</em>}</span>
        {!archived ? (
          <button type="button" className="ny-btn ny-secondary" data-testid="undo-demo-archive" onClick={() => {
            setArchived(true);
            showUndo("Client archived", () => setArchived(false), { description: "Hidden from the client list. Quotes, invoices and jobs are kept.", undoneMessage: "Client restored" });
          }}>Archive client</button>
        ) : <span className="rh-muted">Archived. Tap Undo on the message to restore.</span>}
      </div>
    </section>
  );
}

const empty = new URLSearchParams(location.search).get("empty") === "1";

createRoot(document.getElementById("root")!).render(
  <MemoryRouter>
    <div className="fd-stage" style={{ minHeight: "100vh" }}>
      <div className="fd-canvas" style={{ position: "relative", padding: 16, maxWidth: 1100, margin: "0 auto" }}>
        <p style={{ fontSize: 13, color: "#4e6d86", margin: "4px 0 12px" }}>Admin Home · sample data</p>
        <NeedsYouQueue items={empty ? [] : items} onAction={async () => { await new Promise((r) => setTimeout(r, 150)); return true; }} onOpen={() => {}} />
        <UndoDemo />
      </div>
    </div>
    <Toaster />
    <Sonner />
  </MemoryRouter>,
);
