import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
import { NeedsYouQueue } from "./NeedsYouQueue";
import { deriveNeedsYou } from "@/lib/needsYou";
import type { DueRow } from "@/lib/invoiceDue";
import type { NeedsYouAction, NeedsYouItem } from "@/lib/needsYou";

const items = deriveNeedsYou({
  revisions: [{ id: "r1", quote_id: "q1", total: 12000, original_total: 10000, quote_number: "Q-1", customer_name: "Willem" }],
  requests: [{ id: "a", job_id: "j1", customer_name: "Job one", as_quoted: true }],
  due: [{ invoice_id: "i1", invoice_number: "INV-1", customer_id: null, customer_name: "Client A", customer_email: null, amount_due: 5000, due: "2026-12-01", days: 3, step: "plus3", rep_id: null, followup_id: null, followup_status: null, followup_step: null, followup_subject: null, followup_message: null } as DueRow],
});

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("NeedsYouQueue", () => {
  it("shows the count and removes a card after its action succeeds", async () => {
    const onAction = vi.fn(async (_item: NeedsYouItem, _action: NeedsYouAction) => true);
    wrap(<NeedsYouQueue items={items} onAction={onAction} />);
    expect(screen.getByTestId("needs-you-count")).toHaveTextContent("3");
    fireEvent.click(screen.getAllByTestId("needs-you-primary")[1]);
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
    expect(onAction.mock.calls[0][1]).toMatchObject({ key: "approve_request" });
    await waitFor(() => expect(screen.getByTestId("needs-you-count")).toHaveTextContent("2"));
    await waitFor(() => expect(screen.queryByText("Job one")).toBeNull());
  });

  it("keeps the card when the action is cancelled or fails", async () => {
    const onAction = vi.fn(async () => false);
    wrap(<NeedsYouQueue items={items} onAction={onAction} />);
    fireEvent.click(screen.getAllByTestId("needs-you-primary")[0]);
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.getByTestId("needs-you-count")).toHaveTextContent("3");
  });

  it("opens instead of acting for Open links", async () => {
    const onAction = vi.fn(async () => true);
    const onOpen = vi.fn();
    wrap(<NeedsYouQueue items={items} onAction={onAction} onOpen={onOpen} />);
    fireEvent.click(screen.getAllByTestId("needs-you-secondary")[2]);
    expect(onOpen).toHaveBeenCalledWith("/admin/invoices/i1");
    expect(onAction).not.toHaveBeenCalled();
  });

  it("shows the empty state", () => {
    wrap(<NeedsYouQueue items={[]} onAction={async () => true} />);
    expect(screen.getByTestId("needs-you-empty")).toHaveTextContent("Nothing needs you right now");
    expect(screen.getByTestId("needs-you-count")).toHaveTextContent("0");
  });
});
