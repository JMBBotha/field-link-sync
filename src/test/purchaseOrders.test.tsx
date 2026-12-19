import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { groupByStage, linesWithoutCost, onOrderSummary, poActions, poStage, poWhereLabel, type PoRow } from "@/lib/purchaseOrders";
import { OnOrderCard, PurchaseOrderDetail, PurchaseOrderList, QuotePoStrip } from "@/components/purchasing/PurchaseOrdersView";
import { v8More } from "@/components/v8/v8Nav";

// Shaped like Johan Peyper's quote Q-2026-0072: 2 × Daikin FTXF35F at R10 224 excl VAT.
const peyper = (over: Partial<PoRow> = {}): PoRow => ({
  id: "po-1", po_number: "PO-Q-2026-0072-01", status: "draft", source: "quote_accept",
  supplier_name: "DAIKIN AIR CONDITIONING ", supplier_emails: ["orders@daikin.co.za"], client_name: "Johan Peyper",
  quote_id: "q-72", quote_number: "Q-2026-0072", job_id: null, invoice_id: "inv-35", invoice_number: "0010035",
  subtotal: 20448, vat_amount: 3067.2, total: 23515.2, created_at: "2026-12-14T05:50:00Z", sent_at: null, received_at: null,
  lines: [{ id: "l1", model_code: "FTXF35F", description: "Daikin Sensira 12000 BTU", qty: 2, unit_cost_excl_vat: 10224, line_total_excl_vat: 20448 }],
  ...over,
});

describe("purchase order stages", () => {
  it("maps the stored statuses to three plain stages", () => {
    expect(poStage("draft")).toBe("draft");
    expect(poStage("approved")).toBe("draft");
    expect(poStage("sent")).toBe("ordered");
    expect(poStage("ordered")).toBe("ordered");
    expect(poStage("received")).toBe("received");
    expect(poStage("cancelled")).toBe("cancelled");
  });

  it("on order = ordered and not received; drafts and received are kept apart", () => {
    const s = onOrderSummary([
      peyper({ status: "sent", total: 23515.2 }),
      peyper({ status: "ordered", total: 1000.1 }),
      peyper({ status: "draft", total: 500 }),
      peyper({ status: "received", total: 999 }),
      peyper({ status: "cancelled", total: 12345 }),
    ]);
    expect(s).toEqual({ onOrder: 24515.3, onOrderCount: 2, drafts: 500, draftCount: 1, received: 999, receivedCount: 1 });
  });

  it("buttons: draft can be emailed or marked ordered; ordered can be received; received is final", () => {
    expect(poActions(peyper())).toEqual(["send", "mark_ordered", "cancel"]);
    expect(poActions(peyper({ supplier_emails: [] }))).toEqual(["mark_ordered", "cancel"]);
    expect(poActions(peyper({ status: "sent" }))).toEqual(["mark_received"]);
    expect(poActions(peyper({ status: "received" }))).toEqual([]);
    expect(poActions(peyper({ status: "cancelled" }))).toEqual([]);
  });

  it("groups Draft, Ordered, Received in that order and flags lines with no price", () => {
    const groups = groupByStage([peyper({ id: "a", status: "received" }), peyper({ id: "b" }), peyper({ id: "c", status: "sent" })]);
    expect(groups.map((g) => g.stage)).toEqual(["draft", "ordered", "received"]);
    expect(linesWithoutCost(peyper({ lines: [{ id: "x", model_code: "PIPE", description: null, qty: 6, unit_cost_excl_vat: 0, line_total_excl_vat: 0 }] }))).toBe(1);
  });

  it("says where a PO is in SAST", () => {
    expect(poWhereLabel(peyper())).toBe("Draft · made 14 Dec");
    expect(poWhereLabel(peyper({ status: "ordered", sent_at: "2026-12-15T07:00:00Z" }))).toBe("Ordered 15 Dec");
    expect(poWhereLabel(peyper({ status: "received", received_at: "2026-12-18T21:30:00Z" }))).toBe("Received 18 Dec");
  });
});

describe("purchase order screens", () => {
  it("detail shows the PO number, quote link, lines, VAT and the actions", () => {
    const calls: string[] = [];
    render(<MemoryRouter><PurchaseOrderDetail po={peyper()} onAction={(_, a) => calls.push(a)} /></MemoryRouter>);
    expect(screen.getByTestId("po-number").textContent).toBe("PO-Q-2026-0072-01");
    expect(screen.getByTestId("po-quote-link").getAttribute("href")).toBe("/admin/quote-builder?quoteId=q-72");
    expect(screen.getAllByTestId("po-line")).toHaveLength(1);
    expect(screen.getByTestId("po-total").textContent).toMatch(/23\s?515[.,]20/);
    fireEvent.click(screen.getByTestId("po-action-mark_ordered"));
    expect(calls).toEqual(["mark_ordered"]);
  });

  it("an ordered PO explains it counts as owed until received", () => {
    render(<MemoryRouter><PurchaseOrderDetail po={peyper({ status: "sent" })} onAction={() => {}} /></MemoryRouter>);
    expect(screen.getByTestId("po-liability-note")).toBeTruthy();
    expect(screen.getByTestId("po-action-mark_received")).toBeTruthy();
    expect(screen.queryByTestId("po-action-cancel")).toBeNull();
  });

  it("the on-order card shows ordered totals and drafts apart", () => {
    render(<MemoryRouter><OnOrderCard rows={[peyper({ status: "ordered" }), peyper({ status: "draft", total: 100 })]} href="/admin/purchase-orders" /></MemoryRouter>);
    expect(screen.getByTestId("po-on-order-total").textContent).toMatch(/23\s?515[.,]20/);
    expect(within(screen.getByTestId("po-drafts-total")).getByText(/1 draft$/)).toBeTruthy();
  });

  it("list opens a PO; empty list explains where POs come from", () => {
    const opened: string[] = [];
    const { unmount } = render(<MemoryRouter><PurchaseOrderList rows={[peyper()]} onOpen={(po) => opened.push(po.po_number)} /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("po-row"));
    expect(opened).toEqual(["PO-Q-2026-0072-01"]);
    unmount();
    render(<MemoryRouter><PurchaseOrderList rows={[]} onOpen={() => {}} /></MemoryRouter>);
    expect(screen.getByTestId("po-empty").textContent).toMatch(/quote is accepted/);
  });

  it("quote strip links its PO, or offers to make one when accepted", () => {
    const { unmount } = render(<MemoryRouter><QuotePoStrip rows={[peyper()]} accepted /></MemoryRouter>);
    expect(screen.getByTestId("quote-po-chip").getAttribute("href")).toBe("/admin/purchase-orders/po-1");
    unmount();
    let made = 0;
    render(<MemoryRouter><QuotePoStrip rows={[]} accepted onCreate={() => { made += 1; }} /></MemoryRouter>);
    fireEvent.click(screen.getByTestId("quote-po-create"));
    expect(made).toBe(1);
  });

  it("menu: Purchase orders sits with the supplier pages", () => {
    const group = v8More("admin").find((g) => g.title === "Suppliers & stock")!;
    expect(group.links.map((l) => l.path)).toContain("/admin/purchase-orders");
  });
});
