import { describe, expect, it } from "vitest";
import { deriveNeedsYou, requestFlagText } from "./needsYou";
import type { DueRow } from "@/lib/invoiceDue";

const due = (over: Partial<DueRow>): DueRow => ({
  invoice_id: "i1", invoice_number: "INV-1", customer_id: null, customer_name: "Client A", customer_email: null,
  amount_due: 5000, due: "2026-12-01", days: 3, step: "plus3", rep_id: null,
  followup_id: null, followup_status: null, followup_step: null, followup_subject: null, followup_message: null,
  ...over,
});

describe("deriveNeedsYou", () => {
  it("lists client-revised quotes as quotes awaiting approval with Approve / Reject", () => {
    const items = deriveNeedsYou({ revisions: [{ id: "r1", quote_id: "q1", total: 12000, original_total: 10000, quote_number: "Q-2026-0001", customer_name: "Willem" }] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "quote_revision", tag: "Quote awaiting approval", title: "Q-2026-0001 · Willem", href: "/admin/estimates/q1" });
    expect(items[0].primary.label).toBe("Approve");
    expect(items[0].secondary.label).toBe("Reject");
    expect(items[0].ref.revisionId).toBe("r1");
  });

  it("lists pending technician completions as jobs awaiting sign-off", () => {
    const items = deriveNeedsYou({ requests: [
      { id: "a", job_id: "j1", customer_name: "Job one", as_quoted: true, technician_name: "Sipho" },
      { id: "b", job_id: null, customer_name: "Job two", as_quoted: false, extra_items: [{ name: "Cable", qty: 3 }], extra_hours: 2 },
    ] });
    expect(items.map((i) => i.kind)).toEqual(["job_signoff", "job_signoff"]);
    expect(items[0].detail).toBe("As quoted · finished by Sipho");
    expect(items[0].secondary).toMatchObject({ label: "Open job", href: "/admin/jobs/j1" });
    expect(items[1].detail).toBe("Changes: extra materials and time");
    expect(items[0].primary.label).toBe("Sign off");
  });

  it("lists only overdue final invoices that are not waiting on completion, latest first", () => {
    const items = deriveNeedsYou({ due: [
      due({ invoice_id: "late3", days: 3 }),
      due({ invoice_id: "future", days: -2 }),
      due({ invoice_id: "today", days: 0 }),
      due({ invoice_id: "waiting", days: 9, waiting: true }),
      due({ invoice_id: "late10", days: 10 }),
    ] });
    expect(items.map((i) => i.ref.invoiceId)).toEqual(["late10", "late3"]);
    expect(items[0].primary).toMatchObject({ key: "send_reminder", label: "Send reminder" });
    expect(items[0].secondary).toMatchObject({ key: "open", href: "/admin/invoices/late10" });
  });

  it("offers Approve reminder / Decline to the owner when a reminder draft waits, and Send once approved", () => {
    const pending = due({ followup_id: "f1", followup_status: "pending" });
    const owner = deriveNeedsYou({ due: [pending], isOwner: true })[0];
    expect(owner.primary.key).toBe("approve_followup");
    expect(owner.secondary.key).toBe("decline_followup");
    const staff = deriveNeedsYou({ due: [pending], isOwner: false })[0];
    expect(staff.primary.key).toBe("send_reminder");
    const approved = deriveNeedsYou({ due: [due({ followup_id: "f1", followup_status: "approved" })], isOwner: true })[0];
    expect(approved.primary.key).toBe("send_followup");
  });

  it("does not offer a reminder email at 14+ days late when none is drafted (owner phones)", () => {
    const item = deriveNeedsYou({ due: [due({ days: 15, step: "plus14" })] })[0];
    expect(item.primary.key).toBe("open");
  });

  it("orders quotes, then jobs, then overdue invoices, and is empty when nothing waits", () => {
    const items = deriveNeedsYou({
      revisions: [{ id: "r1", quote_id: "q1", total: 1, original_total: 1 }],
      requests: [{ id: "a", job_id: "j", customer_name: "x", as_quoted: true }],
      due: [due({})],
    });
    expect(items.map((i) => i.kind)).toEqual(["quote_revision", "job_signoff", "invoice_overdue"]);
    expect(deriveNeedsYou({})).toEqual([]);
  });

  it("flags a changed completion", () => {
    expect(requestFlagText({ as_quoted: false, extra_items: [], extra_hours: null })).toBe("Changes: see note");
  });
});
