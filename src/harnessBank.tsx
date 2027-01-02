/** Screenshot harness. Sample FNB alerts modelled on live bank_lines. Not signed in, and not live Massair. */
import { createRoot } from "react-dom/client";
import { useMemo, useState } from "react";
import "./index.css";
import { EyeOff, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BankAllocationList, CHOOSE_CATEGORY, type BankAllocLine } from "@/components/admin/BankAllocationList";
import { formatRand } from "@/utils/formatRand";

const params = new URLSearchParams(window.location.search);
const dark = params.get("theme") !== "light";
const before = params.get("mode") === "before";
const shot = params.get("shot") || "list";
if (dark) document.documentElement.classList.add("dark");

const sample = (over: Partial<BankAllocLine> & { id: string; amount: number; description: string; txn_date?: string; reference?: string | null }): BankAllocLine => ({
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

const LINES: BankAllocLine[] = [
  sample({ id: "1", amount: -657.42, description: "FNB :-) R657.42 reserved for purchase @ Suid Deel Vleis 171 from Current a/c..563591 using card..4552. 21Dec 13:16" }),
  sample({ id: "2", amount: -415, description: "FNB :-) R415.00 reserved for purchase @ N6 Padstal 63 from Current a/c..563591 using card..4552. 21Dec 12:45" }),
  sample({ id: "3", amount: -14400, description: "FNB :-) R14400.00 paid from Current a/c..563591 @ Smartapp. Ref.Abie Croy. 21Dec 10:21", reference: "Abie Croy" }),
  sample({ id: "4", amount: -1728, description: "FNB :-) R1728.00 paid from Current a/c..563591 @ Smartapp. Ref.Document Relieve. 21Dec 11:17", reference: "Document Relieve" }),
  sample({ id: "5", amount: -140.5, description: "FNB :-) R140.50 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 22:08", txn_date: "2026-12-19" }),
  sample({ id: "6", amount: -109.99, description: "FNB :-) R109.99 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 21:24", txn_date: "2026-12-19" }),
  sample({ id: "7", amount: -3000, description: "FNB :-) R3000.00 withdrawn from Current a/c..563591 @ 00604316 ATM. 19Dec 10:53", txn_date: "2026-12-19" }),
  sample({ id: "8", amount: 8500, description: "FNB :-) R8500.00 paid to Current a/c..563591 @ Eft. Ref.Walter Warner. 13Dec 00:00", txn_date: "2026-12-13", reference: "Walter Warner", unmatched_reason: "No invoice, recorded payment, or clear match for this receipt." }),
  sample({ id: "9", amount: 39741.75, description: "FNB :-) R39741.75 paid to Current a/c..563591 @ Online Banking. Ref.0010028.  7Dec 19:31", txn_date: "2026-12-07", reference: "0010028", unmatched_reason: "This receipt can pay more than one invoice. It stays unallocated until a person splits it." }),
];

function BeforeList() {
  return (
    <Card><CardContent className="p-0">
      <ul className="divide-y">
        {LINES.map((l) => (
          <li key={l.id} className="space-y-2 p-3 text-sm">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{l.description || "—"}</div>
                <div className="truncate text-xs text-muted-foreground">{l.txn_date}{l.reference ? ` · ${l.reference}` : ""} · {l.account_label}</div>
                {l.unmatched_reason && <div className="text-xs text-amber-700 dark:text-amber-300">{l.unmatched_reason}</div>}
              </div>
              <div className={`whitespace-nowrap font-semibold ${l.amount > 0 ? "text-emerald-600 dark:text-emerald-300" : ""}`}>{l.amount > 0 ? "+" : "−"}{formatRand(Math.abs(Number(l.amount)))}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="min-h-11 flex-1 sm:flex-none">Allocate</Button>
              <Button size="sm" variant="ghost" className="min-h-11"><EyeOff className="mr-1 h-4 w-4" />Ignore</Button>
            </div>
          </li>
        ))}
      </ul>
    </CardContent></Card>
  );
}

function AfterList() {
  const startExpanded = shot === "expanded" ? new Set(["1"]) : new Set<string>();
  const startSelected = shot === "selected" ? new Set(["5", "6", "3"]) : new Set<string>();
  const [expanded, setExpanded] = useState(startExpanded);
  const [selected, setSelected] = useState(startSelected);
  const [groupSimilar, setGroupSimilar] = useState(true);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [allocateOpen, setAllocateOpen] = useState<string | null>(shot === "expanded" ? "1" : null);
  const lines = useMemo(() => LINES, []);
  return (
    <BankAllocationList
      lines={lines}
      filter="new"
      groupSimilar={groupSimilar}
      onGroupSimilar={setGroupSimilar}
      expanded={expanded}
      onExpanded={setExpanded}
      selected={selected}
      onSelected={setSelected}
      allocateOpen={allocateOpen}
      suggestions={allocateOpen ? { [allocateOpen]: [] } : {}}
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
      onToggleAllocate={(line) => {
        setAllocateOpen((cur) => (cur === line.id ? null : line.id));
        setExpanded((prev) => new Set(prev).add(line.id));
      }}
      onConfirm={() => {}}
      onUndo={() => {}}
      onBulkAllocate={() => {}}
      onBulkIgnore={() => {}}
    />
  );
}

function Harness() {
  return (
    <main className="v8-scope min-h-screen bg-background p-3 pb-28 md:p-6" data-testid="bank-harness">
      <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">
        Demo harness, sample FNB alerts modelled on live bank lines. Not signed in, and no live allocation is written.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm">Unallocated (9)</Button>
        <Button size="sm" variant="outline">Matched (8)</Button>
        <Button size="sm" variant="outline">Ignored (2)</Button>
        <Button size="sm" variant="outline">Could not read (2)</Button>
        <div className="relative min-w-[160px] flex-1"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input placeholder="Search" className="h-9 pl-8" /></div>
      </div>
      <Button size="sm" variant="outline" className="mb-3 w-full sm:w-auto">Try clear matches</Button>
      {before ? <BeforeList /> : <AfterList />}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
