import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BulkMarkSentDialog } from "@/components/documents/BulkMarkSentDialog";

describe("Bulk mark sent dialog", () => {
  it("asks before marking and does not confirm when every selected quote is skipped", () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <BulkMarkSentDialog open markCount={2} already={1} other={0} channel="email" onChannel={() => {}} onOpenChange={() => {}} onConfirm={onConfirm} />,
    );
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("Mark 2 quotes as sent?");
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("This doesn't email the client.");
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("1 already sent, accepted, or paid was skipped.");
    fireEvent.click(screen.getByTestId("bulk-mark-confirm"));
    expect(onConfirm).toHaveBeenCalledOnce();

    rerender(
      <BulkMarkSentDialog open markCount={0} already={2} other={0} channel="email" onChannel={() => {}} onOpenChange={() => {}} onConfirm={onConfirm} />,
    );
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("Nothing to mark as sent");
    expect(screen.getByTestId("bulk-mark-dialog")).toHaveTextContent("None of the selected quotes are drafts. They are already sent, accepted, or paid.");
    expect(screen.queryByTestId("bulk-mark-confirm")).not.toBeInTheDocument();
    expect(screen.queryByText("How was it sent?")).not.toBeInTheDocument();
    expect(screen.queryByText(/Mark 0/)).not.toBeInTheDocument();
  });
});
