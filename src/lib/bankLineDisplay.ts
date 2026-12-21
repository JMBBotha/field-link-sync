/** Display helpers for the bank allocation page. Reads stored description/reference only. */

export interface BankLineDisplayInput {
  id?: string;
  amount: number;
  description: string | null;
  reference: string | null;
  note?: string | null;
  account_label?: string | null;
  txn_date?: string;
  balance?: number | null;
  unmatched_reason?: string | null;
  status?: string;
}

export type BankAlertKind =
  | "card_purchase"
  | "cash_withdrawal"
  | "smartapp_payment"
  | "money_in"
  | "statement"
  | "other";

export interface BankCounterparty {
  name: string | null;
  source: "reference" | "description" | "none";
  kind: BankAlertKind;
}

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";

export function cleanBankText(raw: string | null | undefined): string {
  return (raw || "").replace(/\s+/g, " ").replace(/[.\s]+$/g, "").trim();
}

export function isMoneyIn(amount: number): boolean {
  return Number(amount) > 0;
}

export function bankAlertKind(line: BankLineDisplayInput): BankAlertKind {
  const d = line.description || "";
  if (/reserved for purchase/i.test(d)) return "card_purchase";
  if (/withdrawn from/i.test(d)) return "cash_withdrawal";
  if (/paid from/i.test(d) && /@\s*Smartapp/i.test(d)) return "smartapp_payment";
  if (/paid to/i.test(d) || Number(line.amount) > 0) return "money_in";
  if (d && !/^FNB\s*:-\)/i.test(d)) return "statement";
  return "other";
}

export function bankAlertTypeLabel(kind: BankAlertKind): string {
  if (kind === "card_purchase") return "Card purchases";
  if (kind === "cash_withdrawal") return "Cash withdrawals";
  if (kind === "smartapp_payment") return "Smartapp payments";
  if (kind === "money_in") return "Money in";
  if (kind === "statement") return "Statement lines";
  return "Other spends";
}

function looksLikeInvoiceCode(value: string): boolean {
  const t = value.trim();
  if (/^Q-?\d{4}-?\d+$/i.test(t)) return true;
  if (/^\d{4,}$/.test(t)) return true;
  return false;
}

/** A stored token is a name when it has letters and is not an invoice, quote, or bare account number. */
export function usableBankName(raw: string | null | undefined): string | null {
  const t = cleanBankText(raw);
  if (t.length < 2) return null;
  if (looksLikeInvoiceCode(t)) return null;
  if (!/[A-Za-z]/.test(t)) return null;
  if (/^a\/c\b/i.test(t)) return null;
  return t;
}

/** FNB e-wallet alerts store "Send <payee>". Keep "Send Rev" as stored: that is a reversal, not a person. */
export function stripSendPrefix(name: string): string {
  const m = name.match(/^Send\s+(.+)$/i);
  if (!m) return name;
  const rest = m[1].trim();
  if (/^rev$/i.test(rest)) return name;
  return usableBankName(rest) || name;
}

function nameFromAlertRef(description: string): string | null {
  const m = description.match(new RegExp(`\\bRef\\.\\s*(.+?)\\.(?:\\s+\\d{0,2}\\s*${MONTH}|\\s*$)`, "i"));
  return m ? usableBankName(m[1]) : null;
}

function nameFromCardMerchant(description: string): string | null {
  const m = description.match(/reserved for purchase\s*@\s*(.+?)\s+from\s+/i);
  return m ? usableBankName(m[1]) : null;
}

function nameFromWithdrawal(description: string): string | null {
  const m = description.match(new RegExp(`withdrawn from\\s+.+?@\\s*(.+?)(?:\\.\\s*\\d{0,2}\\s*${MONTH}|\\s*$)`, "i"));
  return m ? usableBankName(m[1]) : null;
}

function nameFromStatement(description: string, amount: number): string | null {
  const d = cleanBankText(description);
  if (!d || /^FNB\s*:-\)/i.test(d)) return null;
  const patterns = [
    /(?:payment|transfer|paid)\s+to\s+(.+)$/i,
    /(?:payshap|magtape)\s+credit\s+(.+)$/i,
    /\b(?:ob\s+)?pmt\s+(.+)$/i,
    /send money app(?:\s+dr)?\s+(?:send\s+)?(.+)$/i,
    /(?:payment|credit)\s+from\s+(.+)$/i,
  ];
  for (const re of patterns) {
    const m = d.match(re);
    const named = m ? usableBankName(m[1]) : null;
    if (named) return stripSendPrefix(named);
  }
  if (/^#/.test(d) || /monthly account fee|service fee|opening balance/i.test(d)) return null;
  if (amount < 0 && usableBankName(d) && d.split(" ").length <= 8) return d;
  return usableBankName(d);
}

export function bankCounterparty(line: BankLineDisplayInput): BankCounterparty {
  const kind = bankAlertKind(line);
  const desc = line.description || "";
  const refName = usableBankName(line.reference);

  if (kind === "card_purchase") {
    const merchant = nameFromCardMerchant(desc);
    if (merchant) return { name: merchant, source: "description", kind };
  }
  if (kind === "cash_withdrawal") {
    const place = nameFromWithdrawal(desc);
    if (place) return { name: place, source: "description", kind };
  }

  if (refName) return { name: stripSendPrefix(refName), source: "reference", kind };

  const alertRef = nameFromAlertRef(desc);
  if (alertRef) return { name: stripSendPrefix(alertRef), source: "description", kind };

  const statement = nameFromStatement(desc, Number(line.amount) || 0);
  if (statement) return { name: statement, source: "description", kind };

  return { name: null, source: "none", kind };
}

export function fromToLabel(line: BankLineDisplayInput): {
  direction: "From" | "To";
  name: string | null;
  text: string;
} {
  const direction = isMoneyIn(Number(line.amount) || 0) ? "From" : "To";
  const { name } = bankCounterparty(line);
  if (name) return { direction, name, text: `${direction}: ${name}` };
  return { direction, name: null, text: `${direction}: not named on this line` };
}

export function bankLineSearchText(line: BankLineDisplayInput): string {
  const party = fromToLabel(line);
  return `${line.description || ""} ${line.reference || ""} ${line.amount} ${party.text} ${party.name || ""} ${line.account_label || ""}`.toLowerCase();
}

export interface BankLineGroup<T extends BankLineDisplayInput> {
  key: string;
  title: string;
  grouped: boolean;
  lines: T[];
  total: number;
}

export function groupBankLines<T extends BankLineDisplayInput>(lines: T[], enabled: boolean): BankLineGroup<T>[] {
  if (!enabled) {
    return [{ key: "all", title: "", grouped: false, lines, total: sumAmounts(lines) }];
  }
  const singles: T[] = [];
  const pending = new Map<string, T[]>();

  for (const line of lines) {
    const party = bankCounterparty(line);
    const key = party.name ? `n:${party.name.toLowerCase()}` : `t:${party.kind}`;
    const list = pending.get(key) || [];
    list.push(line);
    pending.set(key, list);
  }

  const seen = new Set<string>();
  const groups: BankLineGroup<T>[] = [];
  for (const line of lines) {
    const party = bankCounterparty(line);
    const key = party.name ? `n:${party.name.toLowerCase()}` : `t:${party.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const members = pending.get(key) || [];
    if (members.length >= 2) {
      groups.push({
        key,
        title: party.name || bankAlertTypeLabel(party.kind),
        grouped: true,
        lines: members,
        total: sumAmounts(members),
      });
    } else {
      singles.push(members[0]);
    }
  }
  if (singles.length) {
    groups.push({ key: "singles", title: "", grouped: false, lines: singles, total: sumAmounts(singles) });
  }
  return groups;
}

export function sumAmounts(lines: { amount: number }[]): number {
  return Math.round(lines.reduce((n, l) => n + (Number(l.amount) || 0), 0) * 100) / 100;
}

export interface BankSelectionSummary {
  count: number;
  total: number;
  moneyInCount: number;
  spendCount: number;
  canBulkAllocate: boolean;
  allocateBlockedReason: string | null;
}

export function bankSelectionSummary<T extends { id: string; amount: number }>(
  lines: T[],
  selectedIds: Iterable<string>,
): BankSelectionSummary {
  const ids = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  const selected = lines.filter((l) => ids.has(l.id));
  const moneyInCount = selected.filter((l) => Number(l.amount) > 0).length;
  const spendCount = selected.filter((l) => Number(l.amount) < 0).length;
  const count = selected.length;
  let allocateBlockedReason: string | null = null;
  if (count > 0 && moneyInCount > 0) {
    allocateBlockedReason = "Money in is allocated one line at a time. Ignore still works for this selection.";
  } else if (count > 0 && spendCount === 0) {
    allocateBlockedReason = "Only spends can be allocated together.";
  }
  return {
    count,
    total: sumAmounts(selected),
    moneyInCount,
    spendCount,
    canBulkAllocate: count > 0 && moneyInCount === 0 && spendCount === count,
    allocateBlockedReason,
  };
}

export function toggleId(selected: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(selected);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

export function setIds(selected: Set<string>, ids: string[], on: boolean): Set<string> {
  const next = new Set(selected);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}
