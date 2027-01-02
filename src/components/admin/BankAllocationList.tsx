import { Check, ChevronDown, ChevronUp, EyeOff, Loader2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import {
  bankSelectionSummary,
  fromToLabel,
  groupBankLines,
  setIds,
  toggleId,
  type BankLineDisplayInput,
} from "@/lib/bankLineDisplay";
import { formatRand } from "@/utils/formatRand";

export interface BankAllocLine extends BankLineDisplayInput {
  id: string;
  txn_date: string;
  amount: number;
  allocated_amount?: number | null;
  description: string | null;
  reference: string | null;
  status: "new" | "matched" | "ignored";
  matched_payment_id: string | null;
  matched_expense_id: string | null;
  matched_credit_invoice_id?: string | null;
  created_record: boolean;
  account_label: string;
  note: string | null;
  unmatched_reason?: string | null;
  balance?: number | null;
}

export interface BankSuggestion {
  kind: "invoice" | "payment" | "expense";
  target: string;
  label: string | null;
  who: string | null;
  amount: number;
  dt: string | null;
  score: number;
}

const KIND_LABEL: Record<BankSuggestion["kind"], string> = {
  invoice: "Record payment on",
  payment: "Already recorded payment on",
  expense: "Existing expense",
};
export const CHOOSE_CATEGORY = "__choose";

const lineLeft = (l: BankAllocLine) => Math.round(((Number(l.amount) || 0) - (Number(l.allocated_amount) || 0)) * 100) / 100;
const allocationNote = (l: BankAllocLine) => {
  const note = (l.note || "").trim();
  if (!note || note === "fnb_alert") return null;
  return note;
};
const money = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatRand(Math.abs(n))}`;

export function BankAllocationList({
  lines,
  filter,
  groupSimilar,
  onGroupSimilar,
  expanded,
  onExpanded,
  selected,
  onSelected,
  allocateOpen,
  suggestions,
  category,
  vat,
  allocAmount,
  busy,
  bulkBusy,
  bulkCategory,
  bulkVat,
  bulkOpen,
  onBulkCategory,
  onBulkVat,
  onBulkOpen,
  onCategory,
  onVat,
  onAllocAmount,
  onToggleAllocate,
  onConfirm,
  onUndo,
  onBulkAllocate,
  onBulkIgnore,
}: {
  lines: BankAllocLine[];
  filter: "new" | "matched" | "ignored";
  groupSimilar: boolean;
  onGroupSimilar: (v: boolean) => void;
  expanded: Set<string>;
  onExpanded: (next: Set<string>) => void;
  selected: Set<string>;
  onSelected: (next: Set<string>) => void;
  allocateOpen: string | null;
  suggestions: Record<string, BankSuggestion[] | "loading">;
  category: Record<string, string>;
  vat: Record<string, boolean>;
  allocAmount: Record<string, string>;
  busy: string | null;
  bulkBusy: boolean;
  bulkCategory: string;
  bulkVat: boolean;
  bulkOpen: boolean;
  onBulkCategory: (v: string) => void;
  onBulkVat: (v: boolean) => void;
  onBulkOpen: (v: boolean) => void;
  onCategory: (id: string, v: string) => void;
  onVat: (id: string, v: boolean) => void;
  onAllocAmount: (target: string, v: string) => void;
  onToggleAllocate: (line: BankAllocLine) => void;
  onConfirm: (line: BankAllocLine, kind: string, target?: string, amount?: number, category?: string) => void;
  onUndo: (line: BankAllocLine) => void;
  onBulkAllocate: () => void;
  onBulkIgnore: () => void;
}) {
  const groups = groupBankLines(lines, groupSimilar && filter === "new");
  const allExpanded = lines.length > 0 && lines.every((l) => expanded.has(l.id));
  const summary = bankSelectionSummary(lines, selected);
  const selectable = filter === "new";

  const toggleExpand = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onExpanded(next);
  };

  return (
    <div className="space-y-3" data-testid="bank-allocation-list">
      {lines.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 shrink-0"
            onClick={() => onExpanded(allExpanded ? new Set() : new Set(lines.map((l) => l.id)))}
            data-testid="bank-expand-all"
          >
            {allExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {allExpanded ? "Collapse all" : "Expand all"}
          </Button>
          {filter === "new" && (
            <label className="flex min-h-11 shrink-0 items-center justify-between gap-2 rounded-md border bg-card px-3 text-sm" data-testid="bank-group-similar">
              <span>Group similar</span>
              <Switch className="ring-1 ring-white/50" checked={groupSimilar} onCheckedChange={onGroupSimilar} aria-label="Group similar" />
            </label>
          )}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {lines.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {filter === "new"
                ? "No unallocated payments or spends. A line stays here until it is allocated. A receipt that matches one payment already recorded is linked, and no second payment is created."
                : "None."}
            </div>
          ) : (
            <ul className="divide-y">
              {groups.map((group) => (
                <li key={group.key} className="list-none">
                  {group.grouped && (
                    <div className="flex flex-wrap items-center gap-2 bg-muted/40 px-3 py-2" data-testid="bank-group">
                      {selectable && (
                        <label className="flex h-11 w-11 shrink-0 items-center justify-center">
                          <Checkbox
                            data-no-min=""
                            className="h-5 w-5 border-2 border-sky-400 data-[state=checked]:border-sky-400 data-[state=checked]:bg-sky-500"
                            checked={group.lines.every((l) => selected.has(l.id)) ? true : group.lines.some((l) => selected.has(l.id)) ? "indeterminate" : false}
                            onCheckedChange={(v) => onSelected(setIds(selected, group.lines.map((l) => l.id), v === true))}
                            aria-label={`Select ${group.title}`}
                            data-testid="bank-group-check"
                          />
                        </label>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{group.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {group.lines.length} transaction{group.lines.length === 1 ? "" : "s"} · {money(group.total)}
                        </div>
                      </div>
                      {selectable && group.lines.every((l) => l.amount < 0) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11"
                          data-testid="bank-allocate-group"
                          onClick={() => {
                            onSelected(setIds(selected, group.lines.map((l) => l.id), true));
                            onBulkOpen(true);
                          }}
                        >
                          Allocate group
                        </Button>
                      )}
                    </div>
                  )}
                  <ul className="divide-y">
                    {group.lines.map((l) => (
                      <BankLineRow
                        key={l.id}
                        line={l}
                        selectable={selectable}
                        selected={selected.has(l.id)}
                        expanded={expanded.has(l.id)}
                        allocateOpen={allocateOpen === l.id}
                        suggestions={suggestions[l.id]}
                        category={category[l.id] || CHOOSE_CATEGORY}
                        vat={vat[l.id] ?? false}
                        allocAmount={allocAmount}
                        busy={busy === l.id}
                        onSelect={(on) => onSelected(toggleId(selected, l.id, on))}
                        onToggleExpand={() => toggleExpand(l.id)}
                        onToggleAllocate={() => onToggleAllocate(l)}
                        onCategory={(v) => onCategory(l.id, v)}
                        onVat={(v) => onVat(l.id, v)}
                        onAllocAmount={onAllocAmount}
                        onConfirm={(kind, target, amount, cat) => onConfirm(l, kind, target, amount, cat)}
                        onUndo={() => onUndo(l)}
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {selectable && summary.count > 0 && (
        <div
          className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t bg-background/95 p-3 shadow-[0_-4px_14px_rgba(0,0,0,0.18)] backdrop-blur lg:bottom-0"
          data-testid="bank-selection-bar"
        >
          <div className="mx-auto flex max-w-5xl flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">{summary.count} selected</div>
                <div className="whitespace-nowrap text-muted-foreground">{money(summary.total)}</div>
              </div>
              <Button
                size="sm"
                className="min-h-11"
                disabled={!summary.canBulkAllocate || bulkBusy}
                onClick={() => onBulkOpen(true)}
                data-testid="bank-bulk-allocate"
              >
                Allocate {summary.count}
              </Button>
              <Button size="sm" variant="outline" className="min-h-11" disabled={bulkBusy} onClick={onBulkIgnore} data-testid="bank-bulk-ignore">
                {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Ignore
              </Button>
            </div>
            {summary.allocateBlockedReason && (
              <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="bank-bulk-allocate-note">{summary.allocateBlockedReason}</p>
            )}
            {bulkOpen && summary.canBulkAllocate && (
              <div className="space-y-2 rounded-md border bg-muted/30 p-3" data-testid="bank-bulk-allocate-form">
                <div className="text-xs font-medium">Record {summary.count} spends as expenses. Each line stays its own expense, and Undo still works per line.</div>
                <Select value={bulkCategory} onValueChange={onBulkCategory}>
                  <SelectTrigger className="h-11 w-full" data-testid="bank-bulk-category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={CHOOSE_CATEGORY}>Choose a category</SelectItem>
                    {EXPENSE_CATEGORIES.map(([k, lab]) => <SelectItem key={k} value={k}>{lab}</SelectItem>)}
                  </SelectContent>
                </Select>
                <label className="flex min-h-11 items-center gap-2 text-xs">
                  <Switch checked={bulkCategory === "owner_drawings" ? false : bulkVat} disabled={bulkCategory === "owner_drawings"} onCheckedChange={onBulkVat} />
                  VAT claimable
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button size="sm" className="min-h-11" onClick={onBulkAllocate} disabled={bulkBusy} data-testid="bank-bulk-record">
                    {bulkBusy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                    Record {summary.count} expenses
                  </Button>
                  <Button size="sm" variant="outline" className="min-h-11" onClick={() => onBulkOpen(false)}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {selectable && summary.count > 0 && <div className="h-28" aria-hidden />}
    </div>
  );
}

function BankLineRow({
  line: l,
  selectable,
  selected,
  expanded,
  allocateOpen,
  suggestions: s,
  category: chosen,
  vat,
  allocAmount,
  busy,
  onSelect,
  onToggleExpand,
  onToggleAllocate,
  onCategory,
  onVat,
  onAllocAmount,
  onConfirm,
  onUndo,
}: {
  line: BankAllocLine;
  selectable: boolean;
  selected: boolean;
  expanded: boolean;
  allocateOpen: boolean;
  suggestions: BankSuggestion[] | "loading" | undefined;
  category: string;
  vat: boolean;
  allocAmount: Record<string, string>;
  busy: boolean;
  onSelect: (on: boolean) => void;
  onToggleExpand: () => void;
  onToggleAllocate: () => void;
  onCategory: (v: string) => void;
  onVat: (v: boolean) => void;
  onAllocAmount: (target: string, v: string) => void;
  onConfirm: (kind: string, target?: string, amount?: number, category?: string) => void;
  onUndo: () => void;
}) {
  const party = fromToLabel(l);
  const showDetails = expanded || allocateOpen;
  return (
    <li className={`space-y-2 p-3 text-sm ${selected ? "bg-primary/10" : ""}`} data-testid="bank-line">
      <div className="flex items-start gap-3">
        {selectable && (
          <label className="flex h-11 w-11 shrink-0 items-center justify-center">
            <Checkbox
              data-no-min=""
              className="h-5 w-5 border-2 border-sky-400 data-[state=checked]:border-sky-400 data-[state=checked]:bg-sky-500"
              checked={selected}
              onCheckedChange={(v) => onSelect(v === true)}
              aria-label={`Select ${party.text}`}
              data-testid="bank-line-check"
            />
          </label>
        )}
        <button type="button" className="min-w-0 flex-1 text-left" onClick={onToggleExpand} data-testid="bank-line-toggle">
          <div className="text-base font-semibold" data-testid="bank-from-to">{party.text}</div>
          {!party.name && <div className="text-xs text-muted-foreground">No counterparty name is stored on this line. The full bank text is shown below.</div>}
          <div className="whitespace-normal break-words text-sm" data-testid="bank-full-text">{l.description || "—"}</div>
          <div className="text-xs text-muted-foreground">{l.txn_date}{l.reference ? ` · ${l.reference}` : ""} · {l.account_label}</div>
          {l.status === "new" && l.unmatched_reason && <div className="text-xs text-amber-700 dark:text-amber-300" data-testid="bank-unmatched-reason">{l.unmatched_reason}</div>}
          {l.status === "matched" && allocationNote(l) && <div className="text-xs text-muted-foreground" data-testid="bank-allocation-note">{allocationNote(l)}</div>}
        </button>
        <div className={`whitespace-nowrap font-semibold ${l.amount > 0 ? "text-emerald-600 dark:text-emerald-300" : ""}`}>
          {money(Number(l.amount))}
          {l.amount > 0 && lineLeft(l) + 0.005 < Number(l.amount) ? ` · ${formatRand(lineLeft(l))} left` : ""}
        </div>
      </div>

      {showDetails && (
        <div className="space-y-1 rounded-md border bg-muted/30 p-3 text-xs" data-testid="bank-line-details">
          <Detail label="Full text" value={l.description || "—"} />
          <Detail label={party.direction} value={party.name || "Not named on this line"} />
          <Detail label="Reference" value={l.reference || "(none on this alert)"} />
          <Detail label="Account" value={l.account_label ? `FNB a/c ..${l.account_label}` : "—"} />
          <Detail label="Date" value={l.txn_date} />
          <Detail label="Amount" value={money(Number(l.amount))} />
          {l.balance != null && <Detail label="Balance" value={formatRand(Number(l.balance))} />}
          {l.status === "new" && l.unmatched_reason && <Detail label="Why unmatched" value={l.unmatched_reason} />}
        </div>
      )}

      {l.status === "new" ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="min-h-11 flex-1 sm:flex-none" onClick={onToggleAllocate} data-testid="bank-suggest">{allocateOpen ? "Close" : "Allocate"}</Button>
          <Button size="sm" variant="ghost" className="min-h-11" onClick={() => onConfirm("ignore")} disabled={busy}><EyeOff className="mr-1 h-4 w-4" />Ignore</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{l.status === "ignored" ? "Ignored" : l.matched_payment_id ? (l.created_record ? "Payment recorded" : l.matched_credit_invoice_id ? "Linked to payment and credit" : "Linked to payment") : l.created_record ? "Expense created" : "Linked to expense"}</Badge>
          <Button size="sm" variant="ghost" onClick={onUndo} disabled={busy}><Undo2 className="mr-1 h-4 w-4" />Undo</Button>
        </div>
      )}

      {allocateOpen && l.status === "new" && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3" data-testid="bank-suggestions">
          {s === "loading" && <Loader2 className="h-4 w-4 animate-spin" />}
          {Array.isArray(s) && s.length === 0 && <p className="text-xs text-muted-foreground">No matching {l.amount > 0 ? "invoice or payment already recorded" : "expense"} (same amount, ref or date ±5 days).</p>}
          {Array.isArray(s) && s.map((c) => (
            <div key={c.kind + c.target} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="bank-suggestion">
              <div className="min-w-0 flex-1 text-xs"><span className="text-muted-foreground">{KIND_LABEL[c.kind]}</span> <span className="font-medium">{c.label}</span>{c.who ? ` · ${c.who}` : ""} · {formatRand(Number(c.amount))}{c.dt ? ` · ${c.dt}` : ""}</div>
              {c.kind === "invoice" && <Input aria-label={`Amount to book on ${c.label || "invoice"}`} className="h-11 w-full sm:h-8 sm:w-28" value={allocAmount[c.target] ?? String(Math.min(lineLeft(l), Number(c.amount) || lineLeft(l)))} onChange={(e) => onAllocAmount(c.target, e.target.value)} />}
              <Button size="sm" className="min-h-11 w-full sm:w-auto" onClick={() => onConfirm(c.kind, c.target, c.kind === "invoice" ? Number(allocAmount[c.target] ?? Math.min(lineLeft(l), Number(c.amount) || lineLeft(l))) : undefined)} disabled={busy} data-testid="bank-confirm"><Check className="mr-1 h-4 w-4" />{c.kind === "payment" ? "Link payment" : "Confirm"}</Button>
            </div>
          ))}
          {l.amount < 0 && (
            <div className="space-y-2 border-t pt-3" data-testid="bank-spend-allocate">
              <div className="text-xs font-medium">Record this spend</div>
              <Select value={chosen} onValueChange={onCategory}>
                <SelectTrigger className="h-11 w-full" data-testid="bank-spend-category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={CHOOSE_CATEGORY}>Choose a category</SelectItem>
                  {EXPENSE_CATEGORIES.map(([k, lab]) => <SelectItem key={k} value={k}>{lab}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex min-h-11 items-center gap-2 text-xs">
                <Switch checked={chosen === "owner_drawings" ? false : vat} disabled={chosen === "owner_drawings"} onCheckedChange={onVat} />
                VAT claimable
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button size="sm" className="min-h-11 w-full sm:w-auto" variant="outline" onClick={() => onConfirm("new_expense")} disabled={busy} data-testid="bank-new-expense">Record expense</Button>
                <Button size="sm" className="min-h-11 w-full sm:w-auto" variant="outline" onClick={() => onConfirm("new_expense", undefined, undefined, "owner_drawings")} disabled={busy} data-testid="bank-drawings">Loan account / owner's drawings</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2">
      <div className="text-muted-foreground">{label}</div>
      <div className="whitespace-normal break-words font-medium">{value}</div>
    </div>
  );
}
