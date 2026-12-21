import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { BankAllocationList, CHOOSE_CATEGORY, type BankAllocLine } from "@/components/admin/BankAllocationList";

const line = (over: Partial<BankAllocLine> & { id: string; amount: number; description: string }): BankAllocLine => ({
  txn_date: "2026-12-21",
  reference: null,
  status: "new",
  matched_payment_id: null,
  matched_expense_id: null,
  created_record: false,
  account_label: "563591",
  note: null,
  unmatched_reason: "No expense, supplier bill, or clear category matches this spend.",
  ...over,
});

const rows: BankAllocLine[] = [
  line({ id: "u1", amount: -140.5, description: "FNB :-) R140.50 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 22:08" }),
  line({ id: "u2", amount: -109.99, description: "FNB :-) R109.99 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 21:24" }),
  line({ id: "p1", amount: -14400, description: "FNB :-) R14400.00 paid from Current a/c..563591 @ Smartapp. Ref.Abie Croy. 21Dec 10:21", reference: "Abie Croy" }),
  line({ id: "in1", amount: 8500, description: "FNB :-) R8500.00 paid to Current a/c..563591 @ Eft. Ref.Walter Warner. 13Dec 00:00", reference: "Walter Warner", unmatched_reason: "No invoice matches this receipt." }),
];

function Harness({ initialSelected = [] as string[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set(initialSelected));
  const [groupSimilar, setGroupSimilar] = useState(true);
  const [bulkOpen, setBulkOpen] = useState(false);
  return (
    <BankAllocationList
      lines={rows}
      filter="new"
      groupSimilar={groupSimilar}
      onGroupSimilar={setGroupSimilar}
      expanded={expanded}
      onExpanded={setExpanded}
      selected={selected}
      onSelected={setSelected}
      allocateOpen={null}
      suggestions={{}}
      category={{}}
      vat={{}}
      allocAmount={{}}
      busy={null}
      bulkBusy={false}
      bulkCategory={CHOOSE_CATEGORY}
      bulkVat={false}
      bulkOpen={bulkOpen}
      onBulkCategory={() => {}}
      onBulkVat={() => {}}
      onBulkOpen={setBulkOpen}
      onCategory={() => {}}
      onVat={() => {}}
      onAllocAmount={() => {}}
      onToggleAllocate={() => {}}
      onConfirm={vi.fn()}
      onUndo={() => {}}
      onBulkAllocate={() => {}}
      onBulkIgnore={() => {}}
    />
  );
}

describe("bank allocation list", () => {
  it("shows from/to on each row without expanding, and wraps the full description", () => {
    render(<Harness />);
    expect(screen.getAllByTestId("bank-from-to").map((n) => n.textContent)).toEqual(expect.arrayContaining(["To: Dl*uber Cpt", "To: Abie Croy", "From: Walter Warner"]));
    expect(screen.getByText(/Abie Croy\. 21Dec/)).toBeTruthy();
    expect(screen.getAllByText(/reserved for purchase @ Dl\*uber Cpt from Current/).length).toBe(2);
  });

  it("expands a row to the stored details", () => {
    render(<Harness />);
    fireEvent.click(screen.getAllByTestId("bank-line-toggle")[0]);
    expect(screen.getByTestId("bank-line-details").textContent).toMatch(/Full text/);
    expect(screen.getByTestId("bank-line-details").textContent).toMatch(/Dl\*uber Cpt/);
    expect(screen.getByTestId("bank-line-details").textContent).toMatch(/Why unmatched/);
  });

  it("groups similar spends and can select the group", () => {
    render(<Harness />);
    expect(screen.getByTestId("bank-group").textContent).toMatch(/Dl\*uber Cpt/);
    expect(screen.getByTestId("bank-group").textContent).toMatch(/2 transactions/);
    fireEvent.click(screen.getByTestId("bank-group-check"));
    expect(screen.getByTestId("bank-group-check")).toHaveAttribute("data-no-min");
    expect(screen.getByTestId("bank-selection-bar").textContent).toMatch(/2 selected/);
    expect(screen.getByTestId("bank-bulk-allocate")).not.toBeDisabled();
  });

  it("disables bulk Allocate when money in is selected", () => {
    render(<Harness initialSelected={["p1", "in1"]} />);
    expect(screen.getByTestId("bank-bulk-allocate")).toBeDisabled();
    expect(screen.getByTestId("bank-bulk-allocate-note").textContent).toMatch(/one line at a time/);
    expect(screen.getByTestId("bank-bulk-ignore")).not.toBeDisabled();
  });
});
