/** Purchase orders: one simple view of the existing purchase_orders rows (Johan 14 Dec 07:47).
 *  Stages: Draft -> Ordered (sent to the supplier) -> Received (goods in). Pure functions, nothing written here. */
export type PoStatus = "draft" | "approved" | "sent" | "ordered" | "received" | "cancelled";
export type PoStage = "draft" | "ordered" | "received" | "cancelled";

export interface PoLine {
  id: string;
  model_code: string | null;
  description: string | null;
  qty: number;
  unit_cost_excl_vat: number;
  line_total_excl_vat: number;
}

export interface PoRow {
  id: string;
  po_number: string;
  status: PoStatus | string;
  source?: string | null;
  supplier_id?: string | null;
  supplier_name: string | null;
  supplier_emails?: string[] | null;
  supplier_account_number?: string | null;
  client_name: string | null;
  quote_id: string | null;
  quote_number?: string | null;
  job_id: string | null;
  invoice_id: string | null;
  invoice_number?: string | null;
  deliver_to?: string | null;
  notes?: string | null;
  subtotal: number;
  vat_amount: number;
  total: number;
  created_at: string;
  sent_at?: string | null;
  received_at?: string | null;
  lines?: PoLine[];
}

export const PO_STAGE_LABEL: Record<PoStage, string> = {
  draft: "Draft",
  ordered: "Ordered",
  received: "Received",
  cancelled: "Cancelled",
};

/** "approved" is still a draft (not with the supplier). "sent" means the supplier has it, so it is ordered. */
export function poStage(status: string | null | undefined): PoStage {
  switch (status) {
    case "sent":
    case "ordered":
      return "ordered";
    case "received":
      return "received";
    case "cancelled":
      return "cancelled";
    default:
      return "draft";
  }
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

export const ON_ORDER_SOURCE =
  "Ordered from suppliers and not received yet, incl. VAT. This is money we owe (or have paid upfront) for stock that is not in yet. When a PO is marked Received it leaves this total: the units count as in stock and the PO becomes a supplier bill to pay.";

export interface OnOrderSummary {
  /** Ordered, not yet received: the committed amount Johan wants as a liability. */
  onOrder: number;
  onOrderCount: number;
  /** Drafts: not with the supplier yet. Already part of Cash-flow health "Job liabilities" once the deposit is in. */
  drafts: number;
  draftCount: number;
  received: number;
  receivedCount: number;
}

export function onOrderSummary(rows: Pick<PoRow, "status" | "total">[]): OnOrderSummary {
  const out: OnOrderSummary = { onOrder: 0, onOrderCount: 0, drafts: 0, draftCount: 0, received: 0, receivedCount: 0 };
  for (const row of rows) {
    const stage = poStage(row.status);
    if (stage === "ordered") { out.onOrder += num(row.total); out.onOrderCount += 1; }
    else if (stage === "draft") { out.drafts += num(row.total); out.draftCount += 1; }
    else if (stage === "received") { out.received += num(row.total); out.receivedCount += 1; }
  }
  out.onOrder = r2(out.onOrder);
  out.drafts = r2(out.drafts);
  out.received = r2(out.received);
  return out;
}

export const STAGE_ORDER: PoStage[] = ["draft", "ordered", "received", "cancelled"];

export function groupByStage<T extends Pick<PoRow, "status" | "created_at">>(rows: T[]): { stage: PoStage; rows: T[] }[] {
  return STAGE_ORDER
    .map((stage) => ({
      stage,
      rows: rows.filter((row) => poStage(row.status) === stage).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    }))
    .filter((group) => group.rows.length > 0);
}

export type PoAction = "send" | "mark_ordered" | "mark_received" | "cancel";

/** The buttons a PO shows. Received and Cancelled are final. */
export function poActions(row: Pick<PoRow, "status" | "supplier_emails">): PoAction[] {
  const stage = poStage(row.status);
  if (stage === "draft") {
    const canEmail = (row.supplier_emails || []).some((email) => /@/.test(email));
    return canEmail ? ["send", "mark_ordered", "cancel"] : ["mark_ordered", "cancel"];
  }
  if (stage === "ordered") return ["mark_received"];
  return [];
}

/** Lines with no supplier cost yet (R0): the office fills the price before ordering. */
export function linesWithoutCost(row: Pick<PoRow, "lines">): number {
  return (row.lines || []).filter((line) => num(line.unit_cost_excl_vat) <= 0).length;
}

export function poDateLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" });
}

/** One plain line for where a PO is: "Draft · made 14 Dec", "Ordered 14 Dec", "Received 18 Dec". */
export function poWhereLabel(row: Pick<PoRow, "status" | "created_at" | "sent_at" | "received_at">): string {
  const stage = poStage(row.status);
  if (stage === "received") return `Received ${poDateLabel(row.received_at || row.sent_at || row.created_at)}`.trim();
  if (stage === "ordered") return `Ordered ${poDateLabel(row.sent_at || row.created_at)}`.trim();
  if (stage === "cancelled") return "Cancelled";
  return `Draft · made ${poDateLabel(row.created_at)}`.trim();
}
