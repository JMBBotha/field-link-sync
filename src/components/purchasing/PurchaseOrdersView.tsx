import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Loader2, PackageCheck, Send, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatRand } from "@/utils/formatRand";
import { invoiceHref, jobHref, quoteHref } from "@/lib/recordLinks";
import {
  ON_ORDER_SOURCE,
  PO_STAGE_LABEL,
  groupByStage,
  linesWithoutCost,
  onOrderSummary,
  poActions,
  poStage,
  poWhereLabel,
  type PoAction,
  type PoRow,
  type PoStage,
} from "@/lib/purchaseOrders";

const STAGE_CLS: Record<PoStage, string> = {
  draft: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  ordered: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  received: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  cancelled: "bg-muted text-muted-foreground",
};

export function PoStagePill({ status }: { status: string }) {
  const stage = poStage(status);
  return <span data-testid="po-stage" className={"rounded px-1.5 py-0.5 text-xs font-medium " + STAGE_CLS[stage]}>{PO_STAGE_LABEL[stage]}</span>;
}

/** The liability figure: ordered from suppliers, not received yet. */
export function OnOrderCard({ rows, href }: { rows: Pick<PoRow, "status" | "total">[]; href?: string }) {
  const s = onOrderSummary(rows);
  return (
    <Card data-testid="po-on-order">
      <CardContent className="p-3 md:p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Owed to suppliers · on order</div>
            <div className="text-2xl font-bold" data-testid="po-on-order-total">{formatRand(s.onOrder)}</div>
            <div className="text-xs text-muted-foreground">{s.onOrderCount} purchase order{s.onOrderCount === 1 ? "" : "s"} ordered, not received yet</div>
          </div>
          <div className="text-xs text-muted-foreground sm:text-right" data-testid="po-drafts-total">
            <div>Drafts not ordered yet</div>
            <div className="text-base font-semibold text-foreground">{formatRand(s.drafts)}</div>
            <div>{s.draftCount} draft{s.draftCount === 1 ? "" : "s"}</div>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{ON_ORDER_SOURCE}</p>
        {href ? <Link to={href} className="mt-1 inline-block text-xs text-[#1590D6] hover:underline" data-testid="po-on-order-link">View purchase orders ›</Link> : null}
      </CardContent>
    </Card>
  );
}

const ACTION_LABEL: Record<PoAction, string> = {
  send: "Email to supplier",
  mark_ordered: "Mark ordered",
  mark_received: "Mark received (in stock)",
  cancel: "Cancel",
};

function ActionButton({ action, busy, onClick }: { action: PoAction; busy: boolean; onClick: () => void }) {
  const Icon = action === "send" ? Send : action === "mark_ordered" ? Truck : action === "mark_received" ? PackageCheck : X;
  const variant = action === "cancel" ? "ghost" : action === "mark_received" || action === "send" ? "default" : "outline";
  return (
    <Button size="sm" variant={variant} className="h-9" disabled={busy} onClick={onClick} data-testid={"po-action-" + action}>
      {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Icon className="mr-1 h-4 w-4" />}
      {ACTION_LABEL[action]}
    </Button>
  );
}

function Steps({ status }: { status: string }) {
  const stage = poStage(status);
  if (stage === "cancelled") return null;
  const order: PoStage[] = ["draft", "ordered", "received"];
  const at = order.indexOf(stage);
  return (
    <ol className="flex items-center gap-1 text-xs" data-testid="po-steps">
      {order.map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          <span className={"flex items-center gap-1 rounded-full px-2 py-0.5 " + (i <= at ? STAGE_CLS[s] : "bg-muted text-muted-foreground")}>
            {i < at ? <CheckCircle2 className="h-3 w-3" /> : null}{PO_STAGE_LABEL[s]}
          </span>
          {i < order.length - 1 ? <span className="text-muted-foreground">›</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function PurchaseOrderDetail({ po, onBack, onAction, busy }: {
  po: PoRow;
  onBack?: () => void;
  onAction?: (po: PoRow, action: PoAction) => void;
  busy?: boolean;
}) {
  const missing = linesWithoutCost(po);
  const stage = poStage(po.status);
  return (
    <div className="space-y-3" data-testid="po-detail">
      {onBack ? <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm text-[#1590D6]" data-testid="po-back"><ArrowLeft className="h-4 w-4" />All purchase orders</button> : null}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">Purchase order</div>
              <h2 className="text-xl font-bold" data-testid="po-number">{po.po_number}</h2>
              <div className="text-sm">{(po.supplier_name || "Supplier").trim()}{po.supplier_account_number ? " · our account " + po.supplier_account_number : ""}</div>
            </div>
            <div className="sm:text-right">
              <PoStagePill status={po.status} />
              <div className="mt-1 text-2xl font-bold" data-testid="po-total">{formatRand(Number(po.total))} <span className="text-xs font-normal text-muted-foreground">incl. VAT</span></div>
            </div>
          </div>
          <Steps status={po.status} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="po-links">
            <span>Client: <b>{po.client_name || "—"}</b></span>
            {po.quote_id ? <Link className="text-[#1590D6] hover:underline" to={quoteHref(po.quote_id)} data-testid="po-quote-link">Quote {po.quote_number || ""}</Link> : null}
            {po.invoice_id ? <Link className="text-[#1590D6] hover:underline" to={invoiceHref(po.invoice_id)}>Invoice {po.invoice_number || ""}</Link> : null}
            {po.job_id ? <Link className="text-[#1590D6] hover:underline" to={jobHref(po.job_id)}>Open job</Link> : <span className="text-muted-foreground">No job booked yet</span>}
          </div>
          <div className="text-xs text-muted-foreground">{poWhereLabel(po)}{po.supplier_emails && po.supplier_emails.length ? " · orders to " + po.supplier_emails.join(", ") : " · no supplier order email on file"}</div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0">
          <div className="divide-y" data-testid="po-lines">
            {(po.lines || []).map((line) => (
              <div key={line.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm" data-testid="po-line">
                <div className="min-w-0">
                  <div className="font-semibold">{line.model_code || "Item"}</div>
                  <div className="text-xs text-muted-foreground">{line.description}</div>
                  {Number(line.unit_cost_excl_vat) <= 0 ? <div className="text-xs font-medium text-amber-700 dark:text-amber-300" data-testid="po-line-nocost">No supplier price yet: check before ordering</div> : null}
                </div>
                <div className="shrink-0 text-right">
                  <div>{Number(line.qty)} × {formatRand(Number(line.unit_cost_excl_vat))}</div>
                  <div className="font-semibold">{formatRand(Number(line.line_total_excl_vat))}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-0.5 border-t px-4 py-3 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal (excl. VAT)</span><span>{formatRand(Number(po.subtotal))}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">VAT 15%</span><span>{formatRand(Number(po.vat_amount))}</span></div>
            <div className="flex justify-between font-bold"><span>Total</span><span>{formatRand(Number(po.total))}</span></div>
          </div>
        </CardContent>
      </Card>
      {missing > 0 ? <p className="text-xs text-amber-700 dark:text-amber-300">{missing} line{missing === 1 ? " has" : "s have"} no supplier price.</p> : null}
      {stage === "ordered" ? <p className="text-xs text-muted-foreground" data-testid="po-liability-note">Counts in "Owed to suppliers · on order" until you mark it received.</p> : null}
      {stage === "received" ? <p className="text-xs text-muted-foreground" data-testid="po-received-note">In stock for this job. A draft supplier bill was added under Supplier bills to check against the supplier's invoice.</p> : null}
      {onAction ? (
        <div className="flex flex-wrap gap-2" data-testid="po-actions">
          {poActions(po).map((action) => <ActionButton key={action} action={action} busy={!!busy} onClick={() => onAction(po, action)} />)}
        </div>
      ) : null}
    </div>
  );
}

export function PurchaseOrderList({ rows, onOpen }: { rows: PoRow[]; onOpen: (po: PoRow) => void }) {
  const groups = groupByStage(rows);
  if (!groups.length) return <p className="text-sm text-muted-foreground" data-testid="po-empty">No purchase orders yet. One is made when a quote is accepted.</p>;
  return (
    <div className="space-y-4" data-testid="po-list">
      {groups.map((group) => (
        <section key={group.stage} data-testid={"po-group-" + group.stage}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{PO_STAGE_LABEL[group.stage]} · {group.rows.length}</h3>
          <div className="space-y-2">
            {group.rows.map((po) => (
              <button key={po.id} type="button" onClick={() => onOpen(po)} className="block w-full text-left" data-testid="po-row">
                <Card className="transition-colors hover:bg-muted/40">
                  <CardContent className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><b>{po.po_number}</b><PoStagePill status={po.status} /></div>
                      <div className="truncate text-sm">{(po.supplier_name || "Supplier").trim()} · {po.client_name || "Client"}</div>
                      <div className="text-xs text-muted-foreground">{poWhereLabel(po)}{po.quote_number ? " · " + po.quote_number : ""}</div>
                    </div>
                    <div className="shrink-0 text-right"><div className="font-semibold">{formatRand(Number(po.total))}</div><div className="text-xs text-muted-foreground">incl. VAT</div></div>
                  </CardContent>
                </Card>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** On the quote: its purchase orders, or a button to make one (accepted quotes only). */
export function QuotePoStrip({ rows, accepted, onCreate, creating }: {
  rows: Pick<PoRow, "id" | "po_number" | "status" | "total" | "supplier_name">[];
  accepted: boolean;
  onCreate?: () => void;
  creating?: boolean;
}) {
  if (!rows.length && !accepted) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="quote-po-strip">
      <span className="text-sm text-muted-foreground">Purchase order</span>
      {rows.map((po) => (
        <Link key={po.id} to={"/admin/purchase-orders/" + po.id} className="flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm hover:bg-muted" data-testid="quote-po-chip">
          <b>{po.po_number}</b><PoStagePill status={po.status} /><span className="text-xs text-muted-foreground">{formatRand(Number(po.total))}</span>
        </Link>
      ))}
      {!rows.length && accepted && onCreate ? (
        <Button size="sm" variant="outline" className="h-7" disabled={creating} onClick={onCreate} data-testid="quote-po-create">
          {creating ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}Create purchase order
        </Button>
      ) : null}
    </div>
  );
}
