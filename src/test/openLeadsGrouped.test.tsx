import { describe, expect, it, vi } from "vitest";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OpenLeadsCard } from "@/components/v8/roleHome/OpenLeadsCard";
import { AdminHomeScreen } from "@/components/v8/roleHome/screens";
import { groupOpenLeadsByClient, parseAmountLabel } from "@/lib/openLeadGroups";
import { buildYardHome } from "@/lib/yardView";
import { MASSAIR_CT_ID } from "@/lib/adminHomeCount";
import type { OpenLeadRow } from "@/lib/yardView";

const CAPE = "CAPE ESTATES PAARL (Pty) Ltd";
const BUILT = "Built Construction Solutions (Pty) Ltd";

const row = (over: Partial<OpenLeadRow> & { id: string }): OpenLeadRow => ({
  kind: "quote",
  customer: CAPE,
  stage: "Quoting",
  typeLabel: null,
  quoteRef: "Q-1",
  amountLabel: "R 10 000",
  href: `/admin/estimates/${over.id}`,
  quoteId: over.id,
  leadId: null,
  customerId: null,
  docStatus: "draft",
  ownerId: null,
  lastActivityAt: "2026-12-01T00:00:00Z",
  stale: false,
  place: null,
  detail: null,
  ...over,
});

/** 24 open leads: 12 Cape Estates, 2 Built Construction, the rest spread over other clients. */
function twentyFour(): OpenLeadRow[] {
  const cape = Array.from({ length: 12 }, (_, i) => row({
    id: `cape${i}`,
    quoteRef: `Q-2026-0${100 + i}`,
    amountLabel: "R 10 000",
    docStatus: i % 2 === 0 ? "draft" : "sent",
    stage: i % 2 === 0 ? "Quoting" : "Waiting on customer",
    place: `Paarl Estate · House ${i + 1}`,
  }));
  const built = [
    row({ id: "built1", customer: BUILT, quoteRef: "Q-2026-0043", amountLabel: "R 991 005", docStatus: "draft" }),
    row({ id: "built2", customer: BUILT, quoteRef: "Q-2026-0044", amountLabel: "R 495 503", docStatus: "sent", stage: "Waiting on customer" }),
  ];
  const others = [
    row({ id: "m1", customer: "Marina van der Merwe" }),
    row({ id: "m2", customer: "marina van der merwe ", docStatus: "viewed", stage: "Waiting on customer" }),
    row({ id: "w1", customer: "Walda Properties", docStatus: "accepted", stage: "Accepted" }),
    row({ id: "f1", customer: "Fourways Air Conditioning", docStatus: "sent", stage: "Waiting on customer" }),
    row({ id: "p1", customer: "PGE Construction Ind CC" }),
    row({ id: "g1", customer: "George King" }),
    row({ id: "a1", customer: "Abie Croy", docStatus: "sent", stage: "Waiting on customer" }),
    row({ id: "k1", customer: "Abie Croy" }),
    row({ id: "r1", customer: "Rick Milliman", docStatus: "sent", stage: "Waiting on customer" }),
    row({ id: "l1", kind: "lead", customer: "Cobus de Jager", stage: "New lead", quoteRef: null, amountLabel: null, quoteId: null, leadId: "l1", docStatus: "pending" }),
  ];
  return [...cape, ...built, ...others];
}

const renderCard = (rows: OpenLeadRow[], actions?: Parameters<typeof OpenLeadsCard>[0]["actions"]) =>
  render(<MemoryRouter><OpenLeadsCard rows={rows} actions={actions} /></MemoryRouter>);

const clientButton = (name: string) =>
  screen.getAllByTestId("open-lead-client-toggle").find((b) => (b.textContent || "").includes(name))!;

describe("Open leads grouped by client", () => {
  it("groups 24 leads into one collapsed row per client, biggest client first", () => {
    const groups = groupOpenLeadsByClient(twentyFour());
    expect(groups[0].customer).toBe(CAPE);
    expect(groups[0].count).toBe(12);
    expect(groups[0].totalLabel).toBe("R 120 000");
    expect(groups[0].summary).toBe("6 draft · 6 sent");
    expect(groups[1].customer).toBe(BUILT);
    expect(groups[1].count).toBe(2);
    // Same client written with different case/spaces is one group.
    expect(groups.find((g) => g.customer === "Marina van der Merwe")?.count).toBe(2);
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(24);
    expect(parseAmountLabel("R76 427")).toBe(76427);
  });

  it("shows one compact button per client, collapsed by default, and expands on tap", () => {
    renderCard(twentyFour());
    const clients = screen.getAllByTestId("open-lead-client");
    expect(clients).toHaveLength(10);
    expect(screen.getByTestId("open-leads-count")).toHaveTextContent("24");
    for (const c of clients) expect(c).toHaveAttribute("data-open", "0");
    // Nothing from inside a client is shown while collapsed.
    expect(screen.queryAllByTestId("open-lead-row")).toHaveLength(0);

    const cape = clientButton("CAPE ESTATES");
    expect(within(cape).getByTestId("open-lead-client-count")).toHaveTextContent("12");
    expect(within(cape).getByTestId("open-lead-client-meta")).toHaveTextContent("R 120 000 · 6 draft · 6 sent");
    fireEvent.click(cape);
    expect(cape).toHaveAttribute("aria-expanded", "true");
    const capeGroup = cape.closest("[data-testid=open-lead-client]") as HTMLElement;
    expect(within(capeGroup).getAllByTestId("open-lead-row")).toHaveLength(12);
    // Other clients stay collapsed.
    expect(screen.getAllByTestId("open-lead-row")).toHaveLength(12);

    const built = clientButton("Built Construction");
    fireEvent.click(built);
    expect(screen.getAllByTestId("open-lead-row")).toHaveLength(14);
    fireEvent.click(cape);
    expect(cape).toHaveAttribute("aria-expanded", "false");
    expect(screen.getAllByTestId("open-lead-row")).toHaveLength(2);
  });

  it("keeps a client with one lead as one compact row too", () => {
    renderCard([row({ id: "solo", customer: "George King" })]);
    expect(screen.getAllByTestId("open-lead-client-toggle")).toHaveLength(1);
    expect(screen.getByTestId("open-lead-client-count")).toHaveTextContent("1");
    expect(screen.queryByTestId("open-lead-row")).toBeNull();
  });

  it("offers WhatsApp, PDF (downloaded) and Email on a draft and marks it with that channel", async () => {
    const onBulkMarkSent = vi.fn(async () => undefined);
    renderCard(twentyFour(), { onBulkMarkSent, canArchive: () => true });
    fireEvent.click(clientButton("Built Construction"));
    const items = screen.getAllByTestId("open-lead-item");
    const draft = items.find((i) => (i.textContent || "").includes("Q-2026-0043"))!;
    const sent = items.find((i) => (i.textContent || "").includes("Q-2026-0044"))!;
    // Already sent: a status mark, no Mark as sent button.
    expect(within(sent).queryByTestId("open-lead-mark-sent")).toBeNull();
    expect(within(sent).getByTestId("open-lead-status")).toHaveTextContent("Sent");

    fireEvent.click(within(draft).getByTestId("open-lead-mark-sent"));
    const choice = screen.getByTestId("open-lead-mark-choice");
    expect(within(choice).getByTestId("open-lead-mark-whatsapp")).toHaveTextContent("WhatsApp");
    expect(within(choice).getByTestId("open-lead-mark-pdf_downloaded")).toHaveTextContent("PDF (downloaded)");
    expect(within(choice).getByTestId("open-lead-mark-email")).toHaveTextContent("Email");
    fireEvent.click(within(choice).getByTestId("open-lead-mark-whatsapp"));
    await Promise.resolve();
    expect(onBulkMarkSent).toHaveBeenCalledTimes(1);
    expect(onBulkMarkSent).toHaveBeenCalledWith([expect.objectContaining({ id: "built1" })], "whatsapp", { already: 0, other: 0 });
  });

  it("marks a draft as sent by PDF, and Cancel closes the choice without marking", async () => {
    const onBulkMarkSent = vi.fn(async () => undefined);
    renderCard(twentyFour(), { onBulkMarkSent });
    fireEvent.click(clientButton("PGE"));
    fireEvent.click(screen.getByTestId("open-lead-mark-sent"));
    fireEvent.click(screen.getByTestId("open-lead-mark-cancel"));
    expect(screen.queryByTestId("open-lead-mark-choice")).toBeNull();
    expect(onBulkMarkSent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("open-lead-mark-sent"));
    fireEvent.click(screen.getByTestId("open-lead-mark-pdf_downloaded"));
    await Promise.resolve();
    expect(onBulkMarkSent).toHaveBeenCalledWith([expect.objectContaining({ id: "p1" })], "pdf_downloaded", { already: 0, other: 0 });
  });

  it("marks all drafts of one client together", async () => {
    const onBulkMarkSent = vi.fn(async () => undefined);
    renderCard(twentyFour(), { onBulkMarkSent });
    fireEvent.click(clientButton("CAPE ESTATES"));
    fireEvent.click(screen.getByTestId("open-lead-group-mark"));
    fireEvent.click(screen.getByTestId("open-lead-mark-pdf_downloaded"));
    await Promise.resolve();
    expect(onBulkMarkSent).toHaveBeenCalledTimes(1);
    const [drafts, ch] = onBulkMarkSent.mock.calls[0] as unknown as [OpenLeadRow[], string];
    expect(drafts).toHaveLength(6);
    expect(drafts.every((d) => d.docStatus === "draft")).toBe(true);
    expect(ch).toBe("pdf_downloaded");
  });

  it("shows no Mark as sent on a new lead or an accepted quote", () => {
    renderCard(twentyFour());
    fireEvent.click(clientButton("Cobus de Jager"));
    fireEvent.click(clientButton("Walda"));
    expect(screen.queryByTestId("open-lead-mark-sent")).toBeNull();
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    expect(screen.getByText("Needs a quote")).toBeInTheDocument();
  });
});

describe("Home without the duplicate Open leads row", () => {
  const model = buildYardHome({
    companyId: MASSAIR_CT_ID,
    now: new Date("2026-12-19T10:00:00+02:00"),
    leads: [{ id: "n1", company_id: MASSAIR_CT_ID, status: "pending", customer_name: "Demo Client 1", primary_intent: "sales", service_type: "installation" }],
    quotes: [{ id: "qd", company_id: MASSAIR_CT_ID, status: "draft", total: 1000, created_at: "2026-12-01", customer_name: "Demo Client 3", quote_number: "D-1" }],
  } as Parameters<typeof buildYardHome>[0]);

  it("drops the compact Open leads row on Admin Home but keeps the Jobs row and the grouped Open leads list", () => {
    render(
      <MemoryRouter>
        <AdminHomeScreen
          eyebrow="" title="Good afternoon, Johan" invoice={null} crew={[]} levels={[]} orders={[]} slices={[]}
          model={model} onSlice={() => undefined} onReview={() => undefined} onInvoice={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("money-open-leads")).toBeNull();
    expect(screen.getByTestId("money-jobs")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Open leads" })).toHaveLength(1);
    expect(screen.getByTestId("open-leads-count")).toHaveTextContent("2");
    expect(screen.queryByTestId("cash-flow-projection")).toBeNull();
  });
});
