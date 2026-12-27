import { HOUSE_EMBED, invoiceHouseLabel, invoiceMatchesSearch } from "@/lib/invoiceHouse";
import { fuzzyFilter, noResultsText, scoreSearch } from "@/lib/fuzzySearch";
import { SentManuallyBadge } from "@/components/documents/MarkSentManually";
import { useRole } from "@/hooks/useRole";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { invoiceMoney, matchesMoneyFilter, type MoneyFilter } from "@/lib/moneySummary";
import ListCard from "@/components/cards/ListCard";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import { cardAccent, invoicePaymentProgress } from "@/lib/proportionalData";
import { FileText, Filter, ChevronRight, Loader2, Search, Plus, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { refreshOnVisit } from "@/lib/queryDefaults";
import { exportToCSV } from "@/lib/csvExport";
import DepositPaymentChip from "@/components/shared/DepositPaymentChip";
import { attachPaymentTotals } from "@/lib/depositInvoice";
import { fetchCreditNotes, type CreditNoteRow } from "@/lib/creditNotes";
import jsPDF from "jspdf";
import { formatRand } from "@/utils/formatRand";
import { parseInvoiceParams, filterInvoices, matchesInvoiceState, clearParams, resolveMoneyFilter, MONEY_LABEL } from "@/lib/drilldown";
import RowMenu from "@/components/shared/RowMenu";
import { useNavigate } from "react-router-dom";
import { buildDepositWhatsAppUrl } from "@/lib/depositShare";
import { publicQuoteUrl } from "@/lib/publicAppUrl";
import { useToast } from "@/hooks/use-toast";
import FilterChips from "@/components/shared/FilterChips";
import { Checkbox } from "@/components/ui/checkbox";
import CreateContractDialog from "@/components/agreements/CreateContractDialog";
import ContractEditorDialog from "@/components/agreements/ContractEditorDialog";
import { sameClientCheck } from "@/lib/agreementTemplates/contracts";
import { blobToBase64, bulkInvoiceEmailGate, combinedInvoicePdfName } from "@/lib/bulkInvoiceEmail";
import { mergePdfBlobs } from "@/lib/bulkQuotePdf";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import InvoiceEmailBar from "@/components/invoicing/InvoiceEmailBar";
import BulkInvoiceEmailDialog from "@/components/invoicing/BulkInvoiceEmailDialog";
import InvoicePdfRoot, { renderInvoicePdfBlob } from "@/components/invoicing/InvoicePdfRoot";
import { useInvoiceDue } from "@/hooks/useInvoiceDue";
import { InvoiceDueChip, FollowupReview } from "@/components/invoiceDue/InvoiceDueChip";
import { dueChip } from "@/lib/invoiceDue";
import { isUnpaid, unpaidBucket, sortUnpaid, BUCKET_LABEL, BUCKET_TONE } from "@/lib/unpaidBuckets";

interface Invoice {
  id: string;
  invoice_number: string;
  customer_name: string;
  grand_total: number;
  status: string;
  created_at: string;
  lead_id: string;
  agent_id: string;
  due_date: string | null;
  paid_date: string | null;
  issue_date: string;
}

interface InvoiceListPageProps {
  agentId?: string;
  onSelectInvoice: (invoice: Invoice) => void;
  onCreateInvoice: () => void;
}

const statusFilters = [
  { value: "all", label: "All" },
  { value: "unpaid", label: "Unpaid" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
  { value: "void", label: "Void" },
];

const getStatusBadge = (status: string) => {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    draft: { bg: "bg-muted", text: "text-muted-foreground", label: "Draft" },
    sent: { bg: "bg-blue-500", text: "text-white", label: "Sent" },
    paid: { bg: "bg-green-500", text: "text-white", label: "Paid" },
    overdue: { bg: "bg-red-500", text: "text-white", label: "Overdue" },
    partially_paid: { bg: "bg-amber-500", text: "text-white", label: "Part paid" },
    part_paid: { bg: "bg-amber-500", text: "text-white", label: "Part paid" },
    void: { bg: "bg-muted", text: "text-muted-foreground", label: "Void" },
    cancelled: { bg: "bg-muted", text: "text-muted-foreground", label: "Cancelled" },
  };
  const c = config[status] || { bg: "bg-muted", text: "text-muted-foreground", label: status };
  return <Badge className={`${c.bg} ${c.text} text-xs px-2 py-0.5`}>{c.label}</Badge>;
};

const formatCurrency = (amount: number) =>
  formatRand(Number(amount) || 0);

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });

/** Invoice search (Johan 15 Dec 2026): number, client + company name, phone, email, address, fuzzy. Keeps the house-number match. */
function invoiceSearchHit(inv: any, search: string): boolean {
  if (!search.trim()) return true;
  if (invoiceMatchesSearch(inv, search)) return true;
  const c = inv.customers || {};
  return fuzzyFilter([inv], search, (i: any) => [
    i.invoice_number, i.customer_name, i.customer_phone, i.customer_email, i.customer_address,
    c.name, c.company_name, c.email, c.phone, c.address, i.notes,
  ]).length > 0;
}
function invoiceSearchScore(inv: any, search: string): number {
  const c = inv.customers || {};
  const base = scoreSearch(search, [
    inv.invoice_number, inv.customer_name, inv.customer_phone, inv.customer_email, inv.customer_address,
    c.name, c.company_name, c.email, c.phone, c.address,
  ]);
  return base || (invoiceMatchesSearch(inv, search) ? 50 : 0);
}

const InvoiceListPage = ({ agentId, onSelectInvoice, onCreateInvoice }: InvoiceListPageProps) => {
  const { isAdmin } = useRole();
  const [search, setSearch] = useState("");
  // Multi-select -> "Create service contract" (same client only, Johan 18 Oct 2026)
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailDidSend, setEmailDidSend] = useState(false);
  const [pdfId, setPdfId] = useState<string | null>(null);
  const { settings } = useCompanySettings();
  const [contractOpen, setContractOpen] = useState(false);
  const [openContractId, setOpenContractId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const { byInvoice: dueBy } = useInvoiceDue();
  const dueFilter = searchParams.get("due");
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const inf = parseInvoiceParams(searchParams);
  const filter = inf.state ?? "all";
  const setParam = (k: string, v: string | null) =>
    setSearchParams((p) => { const n = new URLSearchParams(p); if (v && v !== "all") n.set(k, v); else n.delete(k); return n; });
  // A status chip is a fresh filter: drop hidden due=/money=/kind=/period= drill-down params that would
  // otherwise silently empty the list while the chip count ignores them (Johan 31 Oct t2018u).
  const setFilter = (v: string) => setSearchParams((p) => { const n = new URLSearchParams(p);
    ["due", "money", "kind", "period"].forEach((k) => n.delete(k)); if (v && v !== "all") n.set("state", v); else n.delete("state"); return n; });
  const moneyFilter = resolveMoneyFilter(searchParams) as MoneyFilter | null;
  const moneyIsAlias = !!moneyFilter && !searchParams.get("money");
  const navigate = useNavigate();
  const { toast } = useToast();
  const listQuery = useQuery({
    queryKey: ["invoices", "list", agentId ?? "all"],
    ...refreshOnVisit,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoices")
        .select(`*, ${HOUSE_EMBED}, customers(name, company_name, email, phone, address)`)
        .order("created_at", { ascending: false });
      if (error) throw error;
      let results = (data as unknown as Invoice[]) || [];
      if (agentId) results = results.filter(inv => inv.agent_id === agentId);
      await attachPaymentTotals(results as any[]);
      let payRows: any[] = [];
      let creditRows: CreditNoteRow[] = [];
      if (results.length) {
        const { data: pays } = await supabase.from("payments").select("invoice_id, amount, status, gateway").in("invoice_id", results.map(r => r.id));
        payRows = pays || [];
        creditRows = await fetchCreditNotes(results.map(r => r.id));
      }
      return { invoices: results, payRows, creditRows };
    },
  });
  const invoices = listQuery.data?.invoices ?? [];
  const payRows = listQuery.data?.payRows ?? [];
  const creditRows = listQuery.data?.creditRows ?? [];
  const loading = listQuery.isPending;
  const fetchInvoices = () => { void listQuery.refetch(); };
  // Existing share path: public quote page carries the deposit pay block (ClientDepositActions).
  const sendPayLink = async (inv: any) => {
    const { data } = inv.quote_id
      ? await supabase.from("quotes").select("public_token").eq("id", inv.quote_id).maybeSingle()
      : { data: null as any };
    if (!data?.public_token) { toast({ title: "No pay link", description: "This invoice isn't linked to a shared quote." , variant: "destructive" }); return; }
    window.open(buildDepositWhatsAppUrl(inv.invoice_number, Number(inv.grand_total) || 0, publicQuoteUrl(data.public_token)), "_blank", "noopener");
  };
  const archivedCount = invoices.filter((i: any) => i.archived_at).length;
  const archiveInvoice = async (inv: Invoice, archive: boolean) => {
    const { error } = await (supabase.rpc as any)("archive_void_invoice", { p_invoice_id: inv.id, p_archive: archive });
    if (error) { toast({ title: "Could not update", description: error.message, variant: "destructive" }); return; }
    toast({ title: archive ? `${inv.invoice_number} archived` : `${inv.invoice_number} restored` });
    fetchInvoices();
  };
  // One pipeline for list AND chip counts, so count = list (Johan 31 Oct). Unpaid = any balance owing,
  // overdue, due soon or due on completion; the old due=... filter is merged into it.
  const unpaidMode = inf.state === "unpaid";
  // Collected tile drill-down: every non-void invoice with money received, archived included, so the list adds up to the tile (Johan 2 Nov 18:40).
  const collectedMode = searchParams.get("view") === "collected";
  const paidOf = (inv: Invoice) => invoiceMoney(inv as any, payRows, creditRows).paid;
  const isCollectedRow = (inv: Invoice) => !["void", "cancelled"].includes((inv.status || "").toLowerCase()) && paidOf(inv) > 0;
  const balOf = (inv: Invoice) => invoiceMoney(inv as any, payRows, creditRows).balance;
  const listFor = (state: string | null, chip = false) => {
    const base = invoices.filter((i: any) => showArchived ? !!i.archived_at : !i.archived_at);
    const byState = state === "unpaid" ? base.filter(inv => isUnpaid(inv.status, balOf(inv)))
      // Overdue = past its due date with a balance (date-based, like the Money due tile); not the literal status (audit #4).
      : state === "overdue" ? base.filter(inv => isUnpaid(inv.status, balOf(inv)) && unpaidBucket(inv.status, dueBy.get(inv.id) as any) === "overdue") : filterInvoices(base, chip ? { state: (state as any) ?? null } : { ...inf, state: (state as any) ?? null });
    const rows = byState
    .filter(inv => {
      if (chip || !dueFilter || state === "unpaid" || state === "overdue") return true;
      const d = dueBy.get(inv.id); if (!d) return false;
      return dueFilter === "overdue" ? d.days > 0 : dueFilter === "today" ? d.days === 0 : dueFilter === "soon" ? d.days < 0 && d.days >= -7 : true;
    })
    .filter(inv => {
      if (chip || !moneyFilter) return true;
      const { paid, balance } = invoiceMoney(inv as any, payRows, creditRows);
      return matchesMoneyFilter(inv as any, paid, balance, moneyFilter);
    })
    .filter(inv => invoiceSearchHit(inv as any, search));
    return state === "unpaid" ? sortUnpaid(rows, (inv) => ({ status: inv.status, due: dueBy.get(inv.id) as any })) : rows;
  };
  const filteredInvoices = collectedMode
    ? invoices.filter(isCollectedRow).filter((inv) => invoiceSearchHit(inv as any, search))
    : listFor(inf.state ?? null);
  const rankedInvoices = search.trim()
    ? [...filteredInvoices].sort((a: any, b: any) => invoiceSearchScore(b, search) - invoiceSearchScore(a, search))
    : filteredInvoices;
  const openCollected = () => setSearchParams((p) => { const n = new URLSearchParams(); n.set("view", "collected"); return n; });
  const openOutstanding = () => setSearchParams(() => { const n = new URLSearchParams(); n.set("state", "unpaid"); return n; });

  // Summary stats
  // Shared maths: outstanding = balances after payments/credits; collected counts partial payments.
  const totalOutstanding = invoices
    .filter((inv: any) => !inv.archived_at && isUnpaid(inv.status, balOf(inv)))
    .reduce((sum, inv) => sum + invoiceMoney(inv as any, payRows, creditRows).balance, 0);
  const totalPaid = invoices
    .filter(isCollectedRow)
    .reduce((sum, inv) => sum + paidOf(inv), 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const handleCSVExport = () => {
    if (!isAdmin) return;
    const rows = filteredInvoices.map(inv => ({
      invoice: inv.invoice_number,
      customer: inv.customer_name,
      amount: inv.grand_total,
      status: inv.status,
      issued: inv.issue_date,
      due: inv.due_date || "",
      paid: inv.paid_date || "",
    }));
    exportToCSV(rows, `invoices-${new Date().toISOString().split("T")[0]}`);
  };

  const handlePDFExport = () => {
    if (!isAdmin) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("Invoice Report", 14, 20);
    doc.setFontSize(9);
    doc.text(`Generated: ${new Date().toLocaleDateString("en-ZA")}`, 14, 28);
    doc.text(`Outstanding: ${formatCurrency(totalOutstanding)} | Collected: ${formatCurrency(totalPaid)}`, 14, 34);

    let y = 44;
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.text("Invoice #", 14, y);
    doc.text("Customer", 50, y);
    doc.text("Amount", 120, y);
    doc.text("Status", 155, y);
    doc.text("Date", 180, y);
    y += 6;
    doc.setFont("helvetica", "normal");

    filteredInvoices.forEach(inv => {
      if (y > 280) { doc.addPage(); y = 20; }
      doc.text(inv.invoice_number, 14, y);
      doc.text(inv.customer_name?.slice(0, 35) || "", 50, y);
      doc.text(formatCurrency(inv.grand_total), 120, y);
      doc.text(inv.status, 155, y);
      doc.text(formatDate(inv.issue_date), 180, y);
      y += 5;
    });

    doc.save(`invoices-${new Date().toISOString().split("T")[0]}.pdf`);
  };

  return (
    <div className="v8-scope w-full space-y-4 p-4 sm:p-6 pb-[calc(env(safe-area-inset-bottom)+5rem)] sm:pb-[calc(env(safe-area-inset-bottom)+5rem)] lg:pb-10" data-testid="invoice-list" /* last row scrolls clear of the bottom nav / sticky bars (Johan 13 Oct) */>
      {/* Page header */}
      <div className="v8-navy flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Invoices</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {invoices.length} invoice{invoices.length !== 1 ? "s" : ""}
          </p>
        </div>
        <Button variant="cta" onClick={onCreateInvoice} className="gap-2">
          <Plus className="h-4 w-4" /> New Invoice
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <button type="button" data-testid="tile-outstanding" onClick={openOutstanding}
          className={`min-h-11 rounded-xl bg-card p-3 text-left shadow-sm hover:bg-accent/40 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${unpaidMode && !collectedMode ? "ring-2 ring-primary" : ""}`}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Outstanding</p>
          <p className="text-lg font-bold text-orange-600 dark:text-orange-300">{formatCurrency(totalOutstanding)}</p>
        </button>
        <button type="button" data-testid="tile-collected" onClick={openCollected}
          className={`min-h-11 rounded-xl bg-card p-3 text-left shadow-sm hover:bg-accent/40 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${collectedMode ? "ring-2 ring-primary" : ""}`}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Collected</p>
          <p className="text-lg font-bold text-green-600 dark:text-green-300">{formatCurrency(totalPaid)}</p>
        </button>
      </div>


      {/* Export Buttons: bulk export is owner/admin only (POPIA) */}
      {isAdmin && <div className="flex gap-2 justify-end">
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleCSVExport}>
          <Download className="h-3 w-3 mr-1" />CSV
        </Button>
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handlePDFExport}>
          <FileText className="h-3 w-3 mr-1" />PDF
        </Button>
      </div>}

      <FilterChips
        shown={rankedInvoices.length}
        chips={[
          ...(collectedMode ? [{ key: "view", label: `Money received · ${formatCurrency(totalPaid)}` }] : []),
          ...(moneyIsAlias ? [{ key: "kind", label: MONEY_LABEL[moneyFilter as keyof typeof MONEY_LABEL] }] : []),
          ...(inf.state ? [{ key: "state", label: inf.state === "unpaid" ? "Unpaid (balance owing)" : `State: ${inf.state}` }] : []),
          ...(dueFilter && inf.state !== "unpaid" ? [{ key: "due", label: dueFilter === "soon" ? "Due in 7 days" : dueFilter === "today" ? "Due today" : dueFilter === "overdue" ? "Overdue (past due date)" : `Due: ${dueFilter}` }] : []),
          ...(inf.period ? [{ key: "period", label: inf.period === "today" ? "Today" : /d$/.test(inf.period) ? `Last ${inf.period.replace("d", "")} days` : inf.period }] : []),
        ]}
        onClear={(k) => setSearchParams((p) => clearParams(p, k === "kind" ? ["kind", "state"] : [k]))}
        onClearAll={() => setSearchParams((p) => clearParams(p, ["state", "period", "money", "kind", "due"]))}
      />

      {moneyFilter && !moneyIsAlias && (
        <button onClick={() => setSearchParams((p) => clearParams(p, ["money"]))} className="text-xs rounded-full bg-primary text-primary-foreground px-3 py-1">
          {moneyFilter.replace("_", " ")} · clear ✕
        </button>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search invoices..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10 rounded-xl"
        />
      </div>

      {/* Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {statusFilters.map((f) => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              filter === f.value
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
          >
            {f.label}
            {f.value !== "all" && (
              <span className="ml-1 opacity-70">
                {listFor(f.value, true).length}
              </span>
            )}
          </button>
        ))}
        {(archivedCount > 0 || showArchived) && (
          <button
            onClick={() => setShowArchived((v) => !v)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              showArchived ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
          >
            Archived <span className="ml-1 opacity-70">{archivedCount}</span>
          </button>
        )}
      </div>

      {/* Create Invoice Button */}
      <Button
        onClick={onCreateInvoice}
        variant="outline"
        className="w-full h-11 rounded-xl font-semibold gap-2"
      >
        <Plus className="h-4 w-4" />
        Create New Invoice
      </Button>

      {/* Invoice List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {rankedInvoices.length} invoice{rankedInvoices.length !== 1 ? "s" : ""}
          </p>
          {!selectMode && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSelectMode(true)} data-testid="invoice-select-mode">Select for service contract</Button>
          )}
        </div>

        {selectMode && (() => {
          const picked = filteredInvoices.filter((i) => selected.includes(i.id));
          const check = sameClientCheck(picked.map((i) => ({ id: i.id, customer_id: (i as any).customer_id ?? null, label: i.invoice_number })));
          const gate = bulkInvoiceEmailGate(picked.map((i) => ({
            id: i.id,
            invoice_number: i.invoice_number,
            customer_id: (i as any).customer_id ?? null,
            customer_name: i.customer_name,
            customer_email: (i as any).customer_email ?? null,
            status: i.status,
            grand_total: i.grand_total,
            amount_due: balOf(i),
          })));
          return (
            <InvoiceEmailBar
              selectedCount={selected.length}
              sameClientReason={"reason" in check && selected.length > 0 ? check.reason : null}
              emailCount={gate.included.length}
              emailEnabled={gate.ok}
              emailReason={check.ok ? gate.reason : null}
              contractEnabled={check.ok}
              onCancel={() => { setSelectMode(false); setSelected([]); }}
              onContract={() => setContractOpen(true)}
              onEmail={() => setEmailOpen(true)}
            />
          );
        })()}
        {rankedInvoices.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <FileText className="h-12 w-12 mx-auto mb-3 opacity-30" />
            <p className="text-sm" data-testid="invoices-empty">{search.trim() ? noResultsText(search) : "No invoices found"}</p>
          </div>
        ) : (
          rankedInvoices.map((invoice) => { const due = dueBy.get(invoice.id); const money = invoiceMoney(invoice as any, payRows, creditRows); const pay = invoicePaymentProgress(money.paid, Number(invoice.grand_total) || 0); const accent = cardAccent({ selected: selected.includes(invoice.id), urgent: invoice.status === "overdue" || unpaidBucket(invoice.status, due as any) === "overdue" }); return (
            <div key={invoice.id}>
            <ListCard
              accent={accent}
              bar={<ProportionalDataBar percent={pay.percent} label={pay.label} ariaLabel={pay.ariaLabel} accent={accent} />}
              onOpen={() => (selectMode ? setSelected((s) => (s.includes(invoice.id) ? s.filter((x) => x !== invoice.id) : [...s, invoice.id])) : onSelectInvoice(invoice))}
              leading={selectMode ? <Checkbox checked={selected.includes(invoice.id)} aria-label={`Select ${invoice.invoice_number}`}
                onCheckedChange={() => setSelected((s) => (s.includes(invoice.id) ? s.filter((x) => x !== invoice.id) : [...s, invoice.id]))} /> : undefined}
              stacked
              title={(() => { const h = invoiceHouseLabel(invoice as any); const n = invoice.customer_name || invoice.invoice_number; return h ? <><span data-testid="invoice-house" className="font-bold">{h}</span> · {n}</> : n; })()}
              chip={<>{getStatusBadge(invoice.status)}<DepositPaymentChip invoice={invoice} className="text-xs px-2 py-0.5" />{unpaidMode ? (() => { const b = unpaidBucket(invoice.status, due as any); const tone = BUCKET_TONE[b];
                return <span data-testid="unpaid-bucket" data-bucket={b} onClick={(e) => { if (due) { e.stopPropagation(); setReviewId(reviewId === invoice.id ? null : invoice.id); } }}
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone === "red" ? "bg-[#FDECEC] text-[#C9373C] dark:bg-red-500/15 dark:text-red-200" : tone === "orange" ? "bg-[#FFEBDD] text-[#C2570C] dark:bg-orange-500/15 dark:text-orange-100" : "bg-muted text-muted-foreground"}`}>
                  {b === "completion" ? BUCKET_LABEL.completion : due ? `${BUCKET_LABEL[b]} · ${dueChip(due as any).label}` : BUCKET_LABEL[b]}</span>; })()
                : due && <InvoiceDueChip row={due} onClick={() => setReviewId(reviewId === invoice.id ? null : invoice.id)} />}</>}
              amount={(() => { const m = invoiceMoney(invoice as any, payRows, creditRows); if (collectedMode) return `${formatCurrency(m.paid)} received`; return ["paid", "void", "cancelled", "draft"].includes(invoice.status) ? formatCurrency(invoice.grand_total) : formatCurrency(m.balance); })()}
              date={[invoice.invoice_number, formatDate(invoice.created_at)].join(" · ")}
              trailing={<RowMenu items={[
                { label: "Open", onSelect: () => onSelectInvoice(invoice) },
                { label: "Record payment", onSelect: () => onSelectInvoice(invoice), hidden: invoice.status === "paid" },
                { label: "Send pay link (WhatsApp)", onSelect: () => sendPayLink(invoice), hidden: invoice.status === "paid" || !(invoice as any).quote_id },
                { label: "Open quote", onSelect: () => navigate(`/admin/quote-builder?quoteId=${(invoice as any).quote_id}`), hidden: !(invoice as any).quote_id, separatorBefore: true },
                { label: "Open client", onSelect: () => navigate(`/admin/customers/${(invoice as any).customer_id}`), hidden: !(invoice as any).customer_id },
                { label: (invoice as any).archived_at ? "Restore from archive" : "Archive", onSelect: () => archiveInvoice(invoice, !(invoice as any).archived_at), hidden: !["void", "cancelled"].includes(invoice.status), separatorBefore: true },
              ]} />} />
            {due && reviewId === invoice.id && <FollowupReview row={due} onDone={() => setReviewId(null)} />}
            </div>); })
        )}
      </div>
      {contractOpen && (() => {
        const picked = invoices.filter((i) => selected.includes(i.id));
        const check = sameClientCheck(picked.map((i) => ({ id: i.id, customer_id: (i as any).customer_id ?? null, label: i.invoice_number })));
        if (!("customerId" in check)) return null;
        return (
          <CreateContractDialog open onOpenChange={setContractOpen} customerId={check.customerId} customerName={picked[0]?.customer_name}
            invoiceIds={picked.map((i) => i.id)} onCreated={(id) => { setSelectMode(false); setSelected([]); setOpenContractId(id); }} />
        );
      })()}
      {openContractId && <ContractEditorDialog contractId={openContractId} onClose={() => setOpenContractId(null)} />}
      {emailOpen && (() => {
        const picked = filteredInvoices.filter((i) => selected.includes(i.id));
        const rows = picked.map((i) => ({
          id: i.id,
          invoice_number: i.invoice_number,
          customer_id: (i as any).customer_id ?? null,
          customer_name: i.customer_name,
          customer_email: (i as any).customer_email ?? null,
          status: i.status,
          grand_total: i.grand_total,
          amount_due: balOf(i),
        }));
        const gate = bulkInvoiceEmailGate(rows);
        return (
          <BulkInvoiceEmailDialog
            open
            onOpenChange={(open) => {
              setEmailOpen(open);
              if (!open && emailDidSend) { setSelectMode(false); setSelected([]); setEmailDidSend(false); }
            }}
            rows={gate.included}
            companyName={settings.company_name || "Field Lynk"}
            excludedNote={gate.excluded.map((item) => item.reason).join(" ") || null}
            onSent={() => { setEmailDidSend(true); fetchInvoices(); }}
            buildAttachment={async (ids) => {
              const blobs: Blob[] = [];
              try {
                for (const id of ids) {
                  setPdfId(id);
                  blobs.push(await renderInvoicePdfBlob(id));
                }
                const merged = await mergePdfBlobs(blobs);
                const name = gate.included[0]?.customer_name || picked[0]?.customer_name;
                return { filename: combinedInvoicePdfName(name), content: await blobToBase64(merged) };
              } finally {
                setPdfId(null);
              }
            }}
          />
        );
      })()}
      {pdfId && <InvoicePdfRoot key={pdfId} invoiceId={pdfId} />}
    </div>
  );
};

export default InvoiceListPage;
