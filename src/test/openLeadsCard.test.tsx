import { describe, expect, it, vi } from "vitest";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OpenLeadsCard } from "@/components/v8/roleHome/OpenLeadsCard";
import type { OpenLeadRow } from "@/lib/yardView";

const row = (over: Partial<OpenLeadRow> & { id: string }): OpenLeadRow => ({
  kind: "quote",
  customer: "Old client",
  stage: "Quoting",
  typeLabel: null,
  quoteRef: "0000086",
  amountLabel: "R76 427",
  href: "/admin/estimates/old",
  quoteId: "old",
  leadId: null,
  customerId: null,
  docStatus: "draft",
  ownerId: null,
  lastActivityAt: "2026-08-01T00:00:00Z",
  stale: true,
  place: null,
  detail: null,
  ...over,
});

function expandClients() {
  for (const btn of screen.getAllByTestId("open-lead-client-toggle")) {
    if (btn.getAttribute("aria-expanded") !== "true") fireEvent.click(btn);
  }
}

function renderCard(actions?: Parameters<typeof OpenLeadsCard>[0]["actions"], rows = [row({ id: "quote:old" })]) {
  return render(
    <MemoryRouter>
      <OpenLeadsCard rows={rows} actions={actions} />
    </MemoryRouter>,
  );
}

describe("Open leads card", () => {
  it("shows the old hint, the menu, and asks before archiving old leads", () => {
    const onSend = vi.fn();
    const onArchiveStale = vi.fn();
    renderCard({ forceMenuId: "quote:old", onSend, onArchiveStale, canArchive: () => true });
    expect(screen.getByTestId("open-lead-row")).toHaveAttribute("href", "/admin/estimates/old");
    expect(screen.getByTestId("open-lead-old")).toHaveTextContent("Old — archive?");
    expect(screen.getByTestId("open-lead-menu-send")).toBeInTheDocument();
    expect(screen.getByTestId("open-lead-menu-mark-sent")).toBeInTheDocument();
    expect(screen.getByTestId("open-lead-menu-archive")).toBeInTheDocument();
    expect(screen.getByTestId("open-lead-menu-open")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("open-lead-menu-send"));
    expect(onSend).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("archive-old-leads"));
    expect(screen.getByTestId("archive-old-confirm")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("archive-old-confirm-yes"));
    expect(onArchiveStale).toHaveBeenCalledWith([expect.objectContaining({ id: "quote:old" })]);
  });

  it("ticks rows, shows the bulk bar, and does not send until the review is confirmed", async () => {
    const onBulkMarkSent = vi.fn();
    const confirmBulkSend = vi.fn(async () => [{ customer: "Old client", ok: true, detail: "Sent" }]);
    renderCard({ canArchive: () => true, onBulkMarkSent, confirmBulkSend }, [
      row({ id: "a", customer: "Old client" }),
      row({ id: "b", customer: "Sent client", docStatus: "sent", stage: "Waiting on customer" }),
    ]);
    expandClients();
    fireEvent.click(screen.getAllByTestId("open-lead-tick")[0]);
    fireEvent.click(screen.getAllByTestId("open-lead-tick")[1]);
    expect(screen.getByTestId("open-leads-selected-count")).toHaveTextContent("2 selected");
    expect(screen.getByTestId("open-lead-bulk")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bulk-mark-sent"));
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("Mark 1 quote as sent?");
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("This doesn't email the client.");
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("1 already sent, accepted, or paid was skipped.");
    fireEvent.click(screen.getByTestId("bulk-mark-confirm"));
    expect(onBulkMarkSent).toHaveBeenCalledWith([expect.objectContaining({ id: "a" })], "email", { already: 1, other: 0 });
    expect(await screen.findByTestId("open-lead-next-step")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    fireEvent.click(screen.getAllByTestId("open-lead-tick")[0]);
    fireEvent.click(screen.getByTestId("bulk-send"));
    expect(screen.getByTestId("bulk-send-review")).toBeInTheDocument();
    expect(screen.getByTestId("bulk-send-block")).toHaveTextContent("No email");
    expect(confirmBulkSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("bulk-clear"));
    expect(screen.queryByTestId("open-lead-bulk")).not.toBeInTheDocument();
  });

  it("does not ask to mark 0 quotes when every selected quote is already sent", () => {
    renderCard({ canArchive: () => true }, [
      row({ id: "s1", customer: "Sent client", docStatus: "sent", stage: "Waiting on customer", sentAt: "2026-12-12T08:00:00Z", sentChannel: "email" }),
      row({ id: "s2", customer: "Mailed client", docStatus: "sent", stage: "Waiting on customer", sentAt: "2026-12-11T08:00:00Z", sentChannel: "whatsapp" }),
    ]);
    fireEvent.click(screen.getByLabelText("Select all visible"));
    fireEvent.click(screen.getByTestId("bulk-mark-sent"));
    const dialog = screen.getByTestId("bulk-mark-dialog");
    expect(dialog).toHaveTextContent("Nothing to mark as sent");
    expect(dialog).toHaveTextContent("None of the selected quotes are drafts. They are already sent, accepted, or paid.");
    expect(dialog).not.toHaveTextContent("Mark 0");
    expect(screen.queryByTestId("bulk-mark-confirm")).not.toBeInTheDocument();
  });

  it("shows a green mailed mark, a follow-up due label, and the next-step choices", () => {
    const onPlan = vi.fn();
    renderCard({ canArchive: () => true, onPlan, previewNext: true, initialSelected: ["s1"] }, [
      row({ id: "d1", customer: "Draft client", docStatus: "draft" }),
      row({
        id: "s1",
        customer: "Mailed client",
        docStatus: "sent",
        stage: "Waiting on customer",
        sentAt: "2026-12-12T08:00:00Z",
        sentChannel: "email",
        followupAt: "2026-12-01T08:00:00Z",
      }),
    ]);
    expandClients();
    expect(screen.getByText("Needs to be sent")).toBeInTheDocument();
    expect(screen.getByText("Mailed")).toBeInTheDocument();
    expect(screen.getByTestId("open-lead-sent-ago")).toHaveTextContent(/Sent /);
    expect(screen.getByTestId("open-lead-sent-date")).toHaveTextContent("12 Dec 2026");
    expect(screen.getByText("Follow-up due")).toBeInTheDocument();
    expect(screen.getAllByTestId("open-lead-next").length).toBeGreaterThan(0);
    expect(screen.getByTestId("open-lead-next-step")).toHaveTextContent("Follow up in 1 week");
    expect(screen.getByTestId("open-lead-next-step")).toHaveTextContent("Follow up in 3 weeks");
    expect(screen.getByTestId("open-lead-next-step")).toHaveTextContent("Follow up in 6 weeks");
    expect(screen.getByTestId("open-lead-next-step")).toHaveTextContent("Archive in 3 weeks");
    expect(screen.getByTestId("open-lead-next-step")).toHaveTextContent("Archive in 6 weeks");
    fireEvent.click(screen.getByTestId("open-lead-followup-3w"));
    expect(onPlan).toHaveBeenCalledWith([expect.objectContaining({ id: "s1" })], expect.objectContaining({ kind: "followup" }));
  });

  it("asks for a custom follow-up date as day/month/year", () => {
    const onPlan = vi.fn();
    renderCard({ canArchive: () => true, onPlan, previewNext: true, initialSelected: ["s1"] }, [
      row({ id: "s1", customer: "Mailed client", docStatus: "sent", stage: "Waiting on customer", sentChannel: "email" }),
    ]);
    const field = screen.getByTestId("open-lead-followup-custom");
    expect(field).toHaveAttribute("placeholder", "25/01/2027");
    expect(field).not.toHaveAttribute("type", "date");
    fireEvent.change(field, { target: { value: "01/25/2027" } });
    expect(screen.getByTestId("open-lead-followup-custom-save")).toBeDisabled();
    fireEvent.change(field, { target: { value: "25/01/2027" } });
    expect(screen.getByTestId("open-lead-followup-custom-preview")).toHaveTextContent("Follow up 25 Jan 2027");
    fireEvent.click(screen.getByTestId("open-lead-followup-custom-save"));
    expect(onPlan).toHaveBeenCalledWith([expect.objectContaining({ id: "s1" })], { kind: "followup", at: new Date("2027-01-25T08:00:00+02:00").toISOString() });
  });

  it("shows the house under the client and opens details on touch without dropping the link", () => {
    const previous = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
    })) as typeof window.matchMedia;
    renderCard(undefined, [row({
      id: "quote:old",
      customer: "CAPE ESTATES PAARL (Pty) Ltd",
      place: "Paarl Estate · House 18 with a very long description that should stay on one line",
      detail: {
        client: "CAPE ESTATES PAARL (Pty) Ltd",
        projectHouse: "Paarl Estate · House 18",
        siteAddress: "18 Estate Road, Paarl",
        ref: "0000086",
        amount: "R76 427",
        status: "Quoting",
        sentOn: null,
        viewedOn: null,
        createdOn: "1 Aug",
        lines: ["12 000 BTU midwall"],
        linesLabel: "Lines",
      },
    })]);
    expandClients();
    const place = screen.getByTestId("open-lead-place");
    expect(place).toHaveTextContent("Paarl Estate · House 18");
    expect(place).toHaveClass("rh-sub");
    fireEvent.click(place);
    const peek = screen.getByTestId("home-row-peek");
    expect(peek).toHaveTextContent("Paarl Estate · House 18");
    expect(peek).toHaveTextContent("18 Estate Road, Paarl");
    expect(peek).toHaveTextContent("0000086");
    expect(peek).toHaveTextContent("R76 427");
    expect(peek).toHaveTextContent("Quoting");
    expect(peek).toHaveTextContent("1 Aug");
    expect(peek).toHaveTextContent("12 000 BTU midwall");
    expect(screen.getByTestId("open-lead-row")).toHaveAttribute("href", "/admin/estimates/old");
    // Send, Archive and Open now live in the row's ⋯ menu, so each lead stays one compact line.
    fireEvent.keyDown(screen.getByTestId("open-lead-menu"), { key: "Enter" });
    expect(screen.getByTestId("open-lead-menu-send")).toBeInTheDocument();
    expect(screen.getByTestId("open-lead-menu-open")).toBeInTheDocument();
    window.matchMedia = previous;
  });

  it("hides archive when this person cannot archive the row", () => {
    renderCard({ forceMenuId: "quote:old", canArchive: () => false });
    expect(screen.queryByTestId("open-lead-menu-archive")).not.toBeInTheDocument();
    expect(screen.queryByTestId("archive-old-leads")).not.toBeInTheDocument();
    expect(screen.getByTestId("open-lead-menu-send")).toBeInTheDocument();
  });
});
