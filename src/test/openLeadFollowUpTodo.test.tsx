import { describe, expect, it, vi } from "vitest";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
import { fireEvent, render, screen } from "@testing-library/react";
import { OpenLeadFollowUpTodo } from "@/components/v8/roleHome/OpenLeadFollowUpTodo";
import { renderPreviewSignatureHtml } from "@/lib/previewEmailSignature";
import type { OpenLeadRow } from "@/lib/yardView";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) },
}));

const row = (over: Partial<OpenLeadRow> & { id: string }): OpenLeadRow => ({
  kind: "quote",
  customer: "Malona",
  stage: "Waiting on customer",
  typeLabel: null,
  quoteRef: "Q-2026-0048",
  amountLabel: "R42 800",
  href: "/admin/estimates/wa",
  quoteId: "wa",
  leadId: null,
  customerId: "c1",
  docStatus: "sent",
  ownerId: null,
  lastActivityAt: "2026-12-10",
  stale: false,
  place: null,
  detail: null,
  sentAt: "2026-12-10T08:00:00+02:00",
  followupAt: "2026-12-20T08:00:00+02:00",
  ...over,
});

describe("Open leads follow-up to-do", () => {
  it("shows the due item and keeps it after Not now", async () => {
    const onSend = vi.fn(async () => ({ ok: true, detail: "Sent" }));
    render(<OpenLeadFollowUpTodo rows={[row({ id: "wa" })]} now={new Date("2026-12-20T10:00:00+02:00")} onLoadEmail={async () => "client@example.com"} onSend={onSend} />);
    expect(screen.getByTestId("open-lead-followup-todo")).toHaveTextContent("Malona");
    expect(screen.getByTestId("open-lead-followup-todo")).toHaveTextContent("Q-2026-0048");
    expect(screen.getByTestId("open-lead-followup-ago")).toHaveTextContent("Sent 10 days ago");
    fireEvent.click(screen.getByTestId("open-lead-followup-item"));
    expect(await screen.findByTestId("open-lead-followup-subject")).toHaveValue("Following up on quote Q-2026-0048");
    expect(screen.getByTestId("open-lead-followup-body")).toHaveValue("Hi Malona,\n\nI hope you are well. I am following up on quote Q-2026-0048. Please let me know if you have any questions, or if you would like to get the project scheduled.");
    expect(screen.getByTestId("open-lead-followup-draft")).not.toHaveTextContent("Kind regards");
    expect(screen.getByTestId("open-lead-followup-draft")).not.toHaveTextContent("days ago");
    const signature = screen.getByTestId("open-lead-followup-signature");
    expect(signature).toBeInTheDocument();
    expect(signature.innerHTML).toContain("logo-block-shadow.png");
    expect(signature.innerHTML).toContain("units-pair5.png");
    fireEvent.click(screen.getByTestId("open-lead-followup-not-now"));
    expect(screen.queryByTestId("open-lead-followup-draft")).not.toBeInTheDocument();
    expect(screen.getByTestId("open-lead-followup-item")).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("uses the contact first name and the same signature pictures a quote email sends", async () => {
    const html = renderPreviewSignatureHtml({ name: "Johan Botha", title: "Director", email: "johan@0800becool.co.za" });
    render(
      <OpenLeadFollowUpTodo
        rows={[row({ id: "cape", customer: "CAPE ESTATES PAARL (Pty) Ltd", quoteRef: "0000091", place: "Paarl Estate · House 32" })]}
        now={new Date("2026-12-20T10:00:00+02:00")}
        previewSignatureHtml={html}
        onLoadEmail={async () => "client@example.com"}
        onLoadContact={async () => "Thandi"}
      />,
    );
    fireEvent.click(screen.getByTestId("open-lead-followup-item"));
    expect(await screen.findByTestId("open-lead-followup-body")).toHaveValue("Hi Thandi,\n\nI hope you are well. I am following up on quote 0000091 for Paarl Estate · House 32. Please let me know if you have any questions, or if you would like to get the project scheduled.");
    expect(screen.getByTestId("open-lead-followup-signature").innerHTML).toContain("Johan Botha");
    expect(screen.getByTestId("open-lead-followup-signature").innerHTML).toContain("logo-block-shadow.png");
    expect(screen.getByTestId("open-lead-followup-signature").innerHTML).toContain("units-pair5.png");
  });
});
