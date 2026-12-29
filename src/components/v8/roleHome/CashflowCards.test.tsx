import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { fmtHomeRand, MASSAIR_CT_ID, type HomeInvoice } from "@/lib/adminHomeCount";
import { homeMoneyFigures } from "@/lib/homeMoneyList";
import { buildYardHome } from "@/lib/yardView";
import { YardMoneyStrip } from "./YardHome";

const CT = MASSAIR_CT_ID;
const NOW = new Date("2026-12-18T12:00:00+02:00");

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function invoice(over: Partial<HomeInvoice> & { id: string; grand_total: number }): HomeInvoice {
  return { company_id: CT, status: "sent", sent_at: "2026-11-01", notes: "Final", customer_name: "Client", invoice_number: over.id, ...over };
}

function model(opts: { empty?: boolean; bank?: boolean } = {}) {
  return buildYardHome({
    companyId: CT,
    now: NOW,
    invoices: opts.empty ? [] : [
      invoice({ id: "late1", grand_total: 300000, expected_final_date: "2026-11-20" }),
      invoice({ id: "late2", grand_total: 271927, expected_final_date: "2026-12-05" }),
      invoice({ id: "soon", grand_total: 11283, expected_final_date: "2026-12-21" }),
    ],
    bankState: "ready",
    bank: {
      accounts: [{ id: "a", label: "FNB Business", account_ref: null, include: true, sort: 1 }],
      balances: opts.bank === false ? [] : [{ id: "b", account_id: "a", balance: 9631, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
    },
    booksState: "ready",
    books: { receipts: [], commitments: [], allocations: [] },
  });
}

const show = (m = model()) => render(<MemoryRouter><YardMoneyStrip model={m} /></MemoryRouter>);

describe("home cash-flow cards", () => {
  it("splits the money list into a Cash & balance card and a Money coming in card, with the same figures", () => {
    const m = model();
    show(m);
    const by = (key: string) => homeMoneyFigures(m).find((row) => row.key === key)!;
    const cashCard = screen.getByTestId("cf-cash-card");
    const comingCard = screen.getByTestId("cf-coming-card");
    expect(within(cashCard).getByTestId("money-cash")).toHaveTextContent(by("cash").amountLabel);
    expect(within(cashCard).getByTestId("money-projected")).toHaveTextContent(by("projected").amountLabel);
    expect(within(cashCard).getByTestId("money-date-cash")).toHaveTextContent("FNB · 17 Dec");
    expect(within(comingCard).getByTestId("money-overdue")).toHaveTextContent(by("overdue").amountLabel);
    expect(within(comingCard).getByTestId("money-due-7")).toHaveTextContent(by("due7").amountLabel);
    expect(within(comingCard).getByTestId("money-due-30")).toHaveTextContent(fmtHomeRand(0));
    const total = (by("overdue").amount || 0) + (by("due7").amount || 0) + (by("due30").amount || 0);
    expect(total).toBe(m.expected.next30);
    expect(screen.getByTestId("cf-coming-total")).toHaveTextContent(fmtHomeRand(total));
    expect(screen.getByTestId("cf-bar-coming")).toHaveTextContent(fmtHomeRand(total));
    expect(within(cashCard).getByTestId("money-projected")).toHaveTextContent(fmtHomeRand((m.expected.cash || 0) + total));
    // Old stacked list and inline (i) paragraphs are gone.
    expect(screen.queryByTestId("money-figures")).toBeNull();
    expect(document.querySelector(".money-figure-info")).toBeNull();
    expect(document.querySelector(".money-figure-explain")).toBeNull();
  });

  it("keeps Open leads and Jobs, and still opens their lists", () => {
    show();
    fireEvent.click(screen.getByTestId("money-open-leads"));
    expect(screen.getByTestId("yard-money-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("yard-money-panel-close"));
    fireEvent.click(screen.getByTestId("money-jobs"));
    expect(screen.getByTestId("yard-money-panel")).toBeInTheDocument();
  });

  it("opens an (i) popover with the existing explanation, and closes it with Escape", async () => {
    const m = model();
    show(m);
    const projected = homeMoneyFigures(m).find((row) => row.key === "projected")!;
    expect(screen.queryByText(projected.explain)).toBeNull();
    fireEvent.click(screen.getByTestId("money-info-projected"));
    const pop = await screen.findByTestId("money-info-projected-pop");
    expect(pop).toHaveTextContent(projected.explain);
    expect(pop).toHaveTextContent(projected.info);
    fireEvent.keyDown(document, { key: "Escape" });
    await screen.findByTestId("cf-cash-card");
    expect(screen.queryByTestId("money-info-projected-pop")).toBeNull();
  });

  it("toggles between By due date and Deposits vs finals without showing both lists at once", () => {
    const m = model();
    show(m);
    expect(screen.getByTestId("cf-legend-due")).toBeInTheDocument();
    expect(screen.queryByTestId("money-deposits")).toBeNull();
    fireEvent.click(screen.getByTestId("cf-view-kind"));
    expect(screen.queryByTestId("cf-legend-due")).toBeNull();
    expect(screen.getByTestId("money-deposits")).toHaveTextContent(m.deposits.amountLabel ?? "");
    expect(screen.getByTestId("money-finals")).toHaveTextContent(m.finals.amountLabel ?? "");
    fireEvent.click(screen.getByTestId("money-finals"));
    expect(screen.getByTestId("yard-money-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("cf-view-due"));
    expect(screen.getByTestId("cf-legend-due")).toBeInTheDocument();
  });

  it("opens a due-date row's invoice list", () => {
    show();
    fireEvent.click(screen.getByTestId("money-overdue"));
    expect(screen.getByTestId("yard-money-panel")).toHaveTextContent("Overdue now");
  });

  it("opens the coming-in list from the 30-day bar and the liabilities list from the liabilities bar", () => {
    show();
    fireEvent.click(screen.getByTestId("cf-bar-coming"));
    expect(screen.getByTestId("yard-money-panel")).toHaveTextContent("Coming in (30 days)");
    fireEvent.click(screen.getByTestId("yard-money-panel-close"));
    fireEvent.click(screen.getByTestId("cf-bar-liab"));
    expect(screen.getByTestId("yard-money-panel")).toHaveTextContent("Liabilities");
  });

  it("keeps the liabilities breakdown collapsed until tapped", () => {
    show();
    expect(screen.queryByTestId("cf-liab-detail")).toBeNull();
    const toggle = screen.getByTestId("cf-liab-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("cf-liab-detail")).toBeInTheDocument();
  });

  it("handles nothing coming in, no liabilities and no bank balance", () => {
    show(model({ empty: true, bank: false }));
    expect(screen.getByTestId("money-cash")).toHaveTextContent("—");
    expect(screen.getByTestId("money-date-cash")).toHaveTextContent("No bank balance yet");
    expect(screen.getByTestId("money-projected")).toHaveTextContent("Enter the bank balance");
    expect(screen.getByTestId("cf-coming-total")).toHaveTextContent("R 0");
    expect(screen.getByTestId("cf-bar-liab")).toHaveTextContent("R 0");
    expect(document.querySelectorAll(".cf-donut-seg")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("cf-liab-toggle"));
    expect(screen.getByTestId("money-liabilities")).toBeInTheDocument();
  });
  it("switches the donut to deposits and finals when Deposits vs finals is selected", () => {
    show();
    const donut = screen.getByTestId("cf-donut");
    expect(donut).toHaveAttribute("data-view", "due");
    expect(donut.querySelectorAll(".cf-donut-seg.cf-seg-over").length).toBe(1);
    fireEvent.click(screen.getByTestId("cf-view-kind"));
    expect(donut).toHaveAttribute("data-view", "kind");
    expect(donut.querySelectorAll(".cf-donut-seg.cf-seg-over").length).toBe(0);
    expect(donut.querySelectorAll(".cf-donut-seg.cf-seg-soon").length).toBe(0);
    expect(donut.querySelectorAll(".cf-donut-seg.cf-seg-later").length).toBe(1);
    expect(donut).toHaveTextContent("Deposits + finals");
    // All three invoices are finals, so deposits are R 0 and the ring is all finals.
    expect(screen.getByTestId("cf-coming-total")).toHaveTextContent(fmtHomeRand(300000 + 271927 + 11283));
    fireEvent.click(screen.getByTestId("cf-view-due"));
    expect(donut).toHaveAttribute("data-view", "due");
    expect(donut).toHaveTextContent("In 30 days");
  });

  it("gives the (i) popover its own solid surface class", async () => {
    show();
    fireEvent.click(screen.getByTestId("money-info-cash"));
    expect(await screen.findByTestId("money-info-cash-pop")).toHaveClass("cf-pop");
  });

  it("adds expected money that is not an invoice, and leaves a linked invoice entry out", () => {
    const m = buildYardHome({
      companyId: CT,
      now: NOW,
      invoices: [invoice({ id: "late1", grand_total: 300000, expected_final_date: "2026-11-20" })],
      bankState: "ready",
      bank: {
        accounts: [{ id: "a", label: "FNB Business", account_ref: null, include: true, sort: 1 }],
        balances: [{ id: "b", account_id: "a", balance: 9631, as_of: "2026-12-17", created_at: "2026-12-17T08:00:00Z" }],
      },
      booksState: "ready",
      books: {
        receipts: [
          { id: "linked", source: "manual", invoice_id: "late1", quote_id: null, ref: "late1", client: "Client", part: "final", amount_incl: 300000, vat_incl: 0, expected_date: "2026-11-20", leeway_days: 0, confidence: 60, status: "expected", received_date: null, note: null },
          { id: "open", source: "manual", invoice_id: null, quote_id: null, ref: "OPEN", client: "Harbour", part: "other", amount_incl: 2500, vat_incl: 0, expected_date: "2026-12-20", leeway_days: 0, confidence: 60, status: "expected", received_date: null, note: null },
        ],
        commitments: [],
        allocations: [],
      },
    });
    show(m);
    expect(screen.getByTestId("money-overdue")).toHaveTextContent(fmtHomeRand(300000));
    expect(screen.getByTestId("money-expected-extra")).toHaveTextContent(fmtHomeRand(2500));
    expect(screen.getByTestId("expected-money-count")).toHaveTextContent("1");
    expect(screen.getByTestId("cf-coming-total")).toHaveTextContent(fmtHomeRand(302500));
    expect(screen.getByTestId("cf-bar-coming")).toHaveTextContent(fmtHomeRand(302500));
    expect(screen.getByTestId("money-projected")).toHaveTextContent(fmtHomeRand(9631 + 302500));
    fireEvent.click(screen.getByTestId("money-info-expected-extra"));
    expect(screen.getByTestId("money-info-expected-extra-pop")).toHaveTextContent("counted twice");
    fireEvent.click(screen.getByTestId("cf-view-kind"));
    expect(screen.getByTestId("cf-coming-total")).toHaveTextContent(fmtHomeRand(302500));
    expect(screen.getByTestId("money-expected-extra")).toHaveTextContent(fmtHomeRand(2500));
  });
});
