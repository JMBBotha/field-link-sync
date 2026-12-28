import { useState } from "react";
import { MarkSentManuallyButton, SentManuallyBadge } from "@/components/documents/MarkSentManually";
import { BulkMarkSentDialog } from "@/components/documents/BulkMarkSentDialog";
import { bulkMarkSentDisabledHint, bulkMarkSentResultCopy, invalidateAfterMarkSent, listDocToTarget, runBulkMarkSent, splitMarkSent } from "@/lib/bulkMarkSent";
import { useSearchParams } from "react-router-dom";
import { parseQuoteParams, filterQuoteDocs, clearParams } from "@/lib/drilldown";
import FilterChips from "@/components/shared/FilterChips";
import RowMenu from "@/components/shared/RowMenu";
import QuoteClientDialog from "@/components/quoting/QuoteClientDialog";
import { useQuoteStaffActions } from "@/components/quoting/useQuoteStaffActions";
import { useRole } from "@/hooks/useRole";
import { useSalesRep } from "@/hooks/useSalesRep";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRegisterMandyActions } from "@/lib/mandy/registry";
import { quotesListCompare } from "@/lib/mandy/latestQuote";
import { fuzzyFilter } from "@/lib/fuzzySearch";
import { cn } from "@/lib/utils";
import EmptyState, { emptyActionClass } from "@/components/shared/EmptyState";
import { quotesEmptyCopy } from "@/lib/emptyCopy";
import { QUOTE_TABS, countQuoteTabs, filterQuoteTab, isMyQuote, quoteNextStep, type QuoteTab, type QuoteTabDoc } from "@/lib/quoteTabs";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { useMemo } from "react";
import { topOfListResult, legacyProposalRoute } from "@/lib/mandy/topOfList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import SendQuotesTogetherDialog from "@/components/quoting/SendQuotesTogetherDialog";
import QuotePdfSelectionBar from "@/components/quoting/QuotePdfSelectionBar";
import { useBulkQuotePdf } from "@/hooks/useBulkQuotePdf";
import { sendTogetherBlock } from "@/lib/quoteBundle";
import { useDraftNeeds } from "@/hooks/useDraftNeeds";
import { DraftNeedsChip } from "@/components/quoting/DraftNeedsChip";
import { useQuoteUnitBriefs } from "@/hooks/useQuoteUnitBriefs";

// Compact list date (27 Oct 11:24): "27 Oct", plus "'25" when not this year.
const shortDate = (iso: string) => {
  const d = new Date(iso);
  const s = d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
  return d.getFullYear() === new Date().getFullYear() ? s : `${s} '${String(d.getFullYear()).slice(2)}`;
};
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, Search, FileText, Download, Link2, FileCheck2, ChevronDown, FileSignature, Trash2, Mail } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { ListSkeleton } from "@/components/ui/skeletons";
import { convertQuoteToInvoice } from "@/lib/convertQuoteToInvoice";
import { useAuth } from "@/contexts/AuthContext";
import { useQuoteProfitList, costedLabel } from "@/hooks/useQuoteProfitList";
import { useNavigate } from "react-router-dom";
import StatusPill from "@/components/shared/StatusPill";
import ListCard from "@/components/cards/ListCard";
import ClientRevisionActions from "@/components/quoting/ClientRevisionActions";
import ProportionalDataBar from "@/components/shared/ProportionalDataBar";
import { cardAccent, quoteStageProgress } from "@/lib/proportionalData";

import { useToast } from "@/hooks/use-toast";
import WhatsAppShareButton from "@/components/WhatsAppShareButton";
import HelpTip from "@/components/help/HelpTip";
import { publicQuoteUrl } from "@/lib/publicAppUrl";
import { refreshOnVisit } from "@/lib/queryDefaults";
import { useQuoteDeleteArchive } from "@/components/quoting/QuoteDeleteArchive";

const formatZAR = (n: number) =>
  new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(n);

interface QuotesListProps {
  onCreateNew: () => void;
  onEditQuote: (id: string) => void;
}

/** Customer columns the Quotes list search, names and phones actually read. */
export const QUOTES_LIST_CUSTOMER_SELECT =
  "name, phone, email, company_name, first_name, last_name, address, primary_address_line1, city, search_aliases";

/**
 * Quotes list columns only. Heavy blobs (terms_text, accepted_signature, visual_sections)
 * stay off this query — the list never displays or searches them.
 */
export const QUOTES_LIST_SELECT =
  `id, company_id, customer_id, customer_name, quote_number, status, total, created_at, updated_at, archived_at, public_token, notes, reference_text, client_summary, valid_until, sent_at, viewed_at, accepted_at, accepted_by, declined_at, sales_engineer_id, created_by, owner_id, option_group_id, sent_method, sent_channel, variation_job_id, customers(${QUOTES_LIST_CUSTOMER_SELECT})`;

/** Proposal customer columns the list search, names and phones actually read. */
export const VISUAL_PROPOSALS_LIST_CUSTOMER_SELECT =
  "name, phone, email, company_name, address, primary_address_line1, city";

/** visual_proposals columns the list opens, searches, filters and renders. sections/style stay off. */
export const VISUAL_PROPOSALS_LIST_SELECT =
  `id, client_id, title, status, total, created_at, updated_at, created_by, public_token, proposal_number, reference, sent_at, viewed_at, accepted_at, customers:client_id(${VISUAL_PROPOSALS_LIST_CUSTOMER_SELECT})`;

/** Fields the Quotes list search looks at (Johan 15 Dec 2026: company name too, plus fuzzy). */
export function quoteDocSearchFields(doc: any): (string | null | undefined)[] {
  const c = doc.raw?.customers || {};
  const aliases = Array.isArray(c.search_aliases) ? c.search_aliases : [];
  return [
    doc.ref,
    doc.raw?.proposal_number,
    doc.raw?.reference,
    doc.clientName,
    doc.raw?.customer_name,
    c.name,
    c.company_name,
    c.first_name,
    c.last_name,
    [c.first_name, c.last_name].filter(Boolean).join(" "),
    doc.clientPhone,
    c.phone,
    c.email,
    c.address,
    c.primary_address_line1,
    c.city,
    ...aliases,
    doc.raw?.reference_text,
    doc.raw?.title,
    doc.raw?.client_summary,
    doc.raw?.notes,
  ];
}

const QuotesList = ({ onCreateNew, onEditQuote }: QuotesListProps) => {
  const [search, setSearch] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const qf = parseQuoteParams(searchParams);
  const statusFilter = qf.status.length === 1 ? qf.status[0] : qf.status.length ? qf.status.join(",") : "all";
  const typeFilter: "all" | "estimate" | "proposal" = qf.type ?? "all";
  const setParam = (k: string, v: string | null) =>
    setSearchParams((p) => { const n = new URLSearchParams(p); if (v && v !== "all") n.set(k, v); else n.delete(k); return n; });
  const setStatusFilter = (v: string) => setParam("status", v);
  const setTypeFilter = (v: string) => setParam("type", v);
  const [converting, setConverting] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bundleOpen, setBundleOpen] = useState(false);
  const [markOpen, setMarkOpen] = useState(false);
  const [markChannel, setMarkChannel] = useState("email");
  const [markBusy, setMarkBusy] = useState(false);
  const [markOne, setMarkOne] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<any[] | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const staffActions = useQuoteStaffActions();
  const deleteArchive = useQuoteDeleteArchive();
  const { isAdmin: roleAdmin, isDispatcher: roleDispatcher } = useRole();
  const canDeleteDocs = roleAdmin; // staff can't delete quotes/invoices (Johan 29 Oct; DB enforces)
  const canMarkSent = roleAdmin || roleDispatcher;
  const { isSalesRep: roleSalesRep } = useSalesRep();
  // Invoicing a quote the client has not accepted: office only (admins + non-sales dispatchers). DB trigger enforces it too.
  const canInvoiceUnaccepted = (roleAdmin || roleDispatcher) && !roleSalesRep;
  const [dupQuote, setDupQuote] = useState<any | null>(null);
  const bulkPdf = useBulkQuotePdf();

  const handleConvertToInvoice = async (quoteId: string) => {
    if (!user?.id) return;
    setConverting(quoteId);

    // Optimistic: flip status → accepted immediately in every ["quotes", ...] cache.
    const affected = qc.getQueriesData<any[]>({ queryKey: ["quotes"] });
    const snapshots = affected.map(([k, v]) => [k, v] as const);
    affected.forEach(([k, list]) => {
      if (!Array.isArray(list)) return;
      qc.setQueryData(
        k,
        list.map((q: any) => (q.id === quoteId ? { ...q, status: "accepted" } : q)),
      );
    });

    try {
      const invoiceId = await convertQuoteToInvoice(quoteId, user.id);
      toast({ title: "Invoice created", description: "Draft invoice generated from quote." });
      qc.invalidateQueries({ queryKey: ["quotes"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      navigate(`/admin/invoices?highlight=${invoiceId}`);
    } catch (e: any) {
      // Rollback
      snapshots.forEach(([k, v]) => qc.setQueryData(k, v));
      toast({
        title: e.message || "Conversion failed",
        description: "Reverted the quote. Please try again.",
        variant: "destructive",
      });
    } finally {
      setConverting(null);
    }
  };

  const showArchived = statusFilter === "archived";
  const { data: quotes = [], isLoading } = useQuery({
    queryKey: ["quotes", showArchived ? "archived" : "live"],
    ...refreshOnVisit,
    queryFn: async () => {
      // Search runs in the browser (fuzzy, client + company name), so load every row, past the 1,000-row cap.
      const { data, error } = await fetchAllPages<any>((from, to) => {
        let query = supabase
          .from("quotes")
          .select(QUOTES_LIST_SELECT)
          .neq("status", "superseded")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to);
        query = showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
        return query;
      });
      if (error) throw error;
      return data;
    },
  });

  // Open "Ask for changes" requests from the client page (Johan 2026-10-13). RLS = own company.
  // Profit columns (server-side, company-scoped): admin/owner all; rep own commission; techs nothing.
  const profit = useQuoteProfitList((quotes as any[]).map((q) => q.company_id));
  const { data: changeMsgs = {} } = useQuery({
    queryKey: ["quote-change-requests-open"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("quote_change_requests").select("quote_id, message, created_at").eq("status", "open").order("created_at", { ascending: false });
      const m: Record<string, string> = {};
      for (const r of data || []) if (!m[r.quote_id]) m[r.quote_id] = r.message;
      return m;
    },
  });

  // Client self-adjusted quotes waiting for management (Johan 2026-10-13).
  const { data: pendingRevs = {} } = useQuery({
    queryKey: ["quote-client-revisions-pending"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("quote_client_revisions").select("id, quote_id, total, original_total, lines").eq("status", "pending");
      const m: Record<string, any> = {};
      for (const r of data || []) m[r.quote_id] = r;
      return m;
    },
  });

  const { data: proposals = [] } = useQuery({
    queryKey: ["visual-proposals"],
    queryFn: async () => {
      let query = (supabase as any)
        .from("visual_proposals")
        .select(VISUAL_PROPOSALS_LIST_SELECT)
        .order("created_at", { ascending: false });
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
  });


  // Combined document feed — estimates + proposals in one list.
  const allDocs = [
    ...(quotes as any[]).map((q) => ({
      kind: "estimate" as const,
      id: q.id,
      ref: q.quote_number,
      clientName: q.customers?.name,
      clientPhone: q.customers?.phone,
      status: q.status,
      created_at: q.created_at,
      total: Number(q.total || 0),
      archived: !!q.archived_at,
      raw: q,
    })),
    ...(proposals as any[]).map((p) => ({
      kind: "proposal" as const,
      id: p.id,
      ref: p.title,
      clientName: p.customers?.name,
      clientPhone: p.customers?.phone,
      status: p.status,
      created_at: p.created_at,
      total: Number(p.total || 0),
      raw: p,
    })),
  ]
    .sort(quotesListCompare);
  // Fuzzy search across reference, client + company name, contact, phone, email, site address and notes.
  const searchedDocs = useMemo(() => fuzzyFilter(allDocs, search, quoteDocSearchFields), [allDocs, search]);
  // Design 04 (16 Dec 2026): status tabs with counts + Everyone / My quotes, on the rows already loaded.
  // Old drill-down links (?status=sent,viewed) still filter exactly as before; the tabs take over when no status is set.
  const tabParam = searchParams.get("tab") as QuoteTab | null;
  const tab: QuoteTab = QUOTE_TABS.some((t) => t.key === tabParam) ? (tabParam as QuoteTab) : "all";
  const mine = searchParams.get("who") === "mine";
  const whoFilter = <T extends QuoteTabDoc>(rows: T[]) => (mine ? rows.filter((d) => isMyQuote(d, user?.id)) : rows);
  const legacyStatus = qf.status.filter((s) => s !== "archived").length > 0;
  // Stat cards: same filter minus status, so clicking a card shows exactly that count.
  const statBase = whoFilter(filterQuoteDocs(searchedDocs, { ...qf, status: showArchived ? ["archived"] : [] }));
  const tabCounts = countQuoteTabs(statBase);
  const docs = legacyStatus ? whoFilter(filterQuoteDocs(searchedDocs, qf)) : filterQuoteTab(statBase, showArchived ? "all" : tab);
  const setTab = (t: QuoteTab) => setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("status"); if (t === "all") n.delete("tab"); else n.set("tab", t); return n; });
  const setMine = (v: boolean) => setSearchParams((p) => { const n = new URLSearchParams(p); if (v) n.set("who", "mine"); else n.delete("who"); return n; });

  const statCards = [
    { key: "draft", label: "Draft" },
    { key: "sent", label: "Sent" },
    { key: "accepted", label: "Accepted" },
    { key: "declined", label: "Declined" },
  ].map((s) => {
    const rows = statBase.filter((d) => d.status === s.key);
    return {
      ...s,
      count: rows.length,
      total: rows.reduce((sum, d) => sum + d.total, 0),
    };
  });

  const allSelected = docs.length > 0 && selected.length === docs.length;
  const toggleAll = () => setSelected(allSelected ? [] : docs.map((d) => d.id));
  const toggleOne = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // Only draft documents may be deleted.
  const draftDocs = docs.filter((d) => d.status === "draft");
  const selectedDrafts = draftDocs.filter((d) => selected.includes(d.id));
  // Send together (Johan 13 Oct 14:58): non-draft quotes of one client, one email.
  const selectedDocs = docs.filter((d) => selected.includes(d.id));
  const markTargets = selectedDocs.map((d) => listDocToTarget({ id: d.id, kind: d.kind, status: d.status, archived: (d as { archived?: boolean }).archived, ref: d.ref }));
  const markSplit = splitMarkSent(markTargets);
  const selectedEstimates = selectedDocs.filter((d) => d.kind === "estimate");
  // Red "Needs: …" chip per draft quote (Johan 27 Oct): what's left before it can be sent.
  const draftNeeds = useDraftNeeds(draftDocs.filter((d) => d.kind === "estimate").map((d) => ({ id: d.id, customer_id: d.raw?.customer_id })));
  const unitBriefs = useQuoteUnitBriefs(docs.filter((d) => d.kind === "estimate").map((d) => d.id));
  const bundleBlock = sendTogetherBlock(selectedDocs.map((d) => ({ id: d.id, kind: d.kind, status: d.status, customer_id: d.raw?.customer_id, quote_number: d.ref, needs: draftNeeds[d.id] })));

  const performDelete = async (targets: typeof docs) => {
    setDeleting(true);
    try {
      // Only drafts are ever deleted here (0029: the child clean-up below must never touch an accepted/sent quote).
      const estimateIds = targets.filter((d) => d.kind === "estimate" && String((d as any).status || "").toLowerCase() === "draft").map((d) => d.id);
      const proposalIds = targets.filter((d) => d.kind === "proposal").map((d) => d.id);

      if (estimateIds.length) {
        // Delete the parent FIRST so a permission failure can never orphan/wipe
        // the children. `.select()` tells us which rows were actually removed —
        // an RLS-filtered delete returns no error and no rows.
        let { data: removed, error } = await supabase
          .from("quotes")
          .delete()
          .in("id", estimateIds)
          .eq("status", "draft")
          .select("id");

        // Restrict-only FKs: clear/detach children, then retry the parent.
        if (error && (error as any).code === "23503") {
          // Block deletion when the draft has already produced billing records.
          const { data: linkedInvoices } = await supabase
            .from("invoices")
            .select("id")
            .in("quote_id", estimateIds)
            .limit(1);
          if (linkedInvoices && linkedInvoices.length > 0) {
            throw new Error(
              "This draft has an invoice linked to it. Delete or unlink the invoice first.",
            );
          }
          await supabase.from("quote_items").delete().in("quote_id", estimateIds);
          await supabase.from("quote_line_items").delete().in("quote_id", estimateIds);
          await supabase.from("quote_areas").delete().in("quote_id", estimateIds);
          // Jobs reference quotes with NO ACTION — detach them instead of deleting.
          await supabase.from("jobs").update({ quote_id: null }).in("quote_id", estimateIds);
          ({ data: removed, error } = await supabase
            .from("quotes")
            .delete()
            .in("id", estimateIds)
            .eq("status", "draft")
            .select("id"));
        }
        if (error) throw error;
        if (!removed || removed.length === 0) {
          throw new Error(
            "You do not have permission to delete these drafts. Ask an administrator.",
          );
        }

      }
      if (proposalIds.length) {
        const { data: removed, error } = await (supabase as any)
          .from("visual_proposals")
          .delete()
          .in("id", proposalIds)
          .eq("status", "draft")
          .select("id");
        if (error) throw error;
        if (!removed || removed.length === 0) {
          throw new Error(
            "You do not have permission to delete these drafts. Ask an administrator.",
          );
        }
      }

      setSelected((prev) => prev.filter((id) => !targets.some((t) => t.id === id)));
      qc.invalidateQueries({ queryKey: ["quotes"] });
      qc.invalidateQueries({ queryKey: ["visual-proposals"] });
      toast({
        title: `${targets.length} draft${targets.length !== 1 ? "s" : ""} deleted`,
      });
    } catch (e: any) {
      qc.invalidateQueries({ queryKey: ["quotes"] });
      qc.invalidateQueries({ queryKey: ["visual-proposals"] });
      toast({
        title: "Delete failed",
        description: e.message || "Could not delete the selected drafts.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };


  const refreshMarked = () => invalidateAfterMarkSent(qc);
  const confirmMarkSent = async () => {
    setMarkBusy(true);
    try {
      const result = await runBulkMarkSent(markTargets, markChannel, (args) => (supabase.rpc as any)("mark_document_sent", args));
      refreshMarked();
      const copy = bulkMarkSentResultCopy(result.marked.length, result.already, result.other, result.failed.length);
      toast({
        title: copy.title,
        description: result.failed.length ? `${copy.description} ${result.failed.map((f) => f.label).join(", ")}` : copy.description,
        variant: copy.ok ? "default" : "destructive",
      });
      setMarkOpen(false);
      if (result.marked.length) setSelected((prev) => prev.filter((id) => !result.marked.includes(id)));
    } finally {
      setMarkBusy(false);
    }
  };

  const openDoc = (doc: (typeof docs)[number]) => {
    if (doc.kind === "proposal") navigate(legacyProposalRoute(doc));
    else navigate(`/admin/estimates/${doc.id}`);
  };

  // Mandy "open the top one": the first row of THIS list, in its current sort + filters.
  useRegisterMandyActions({
    open_top_quote: async () => topOfListResult(docs, openDoc),
  });

  const menuFor = (doc: any) => { const quote = doc.raw; return [
                                { label: "Open", onSelect: () => openDoc(doc) },
                                { label: "Edit", onSelect: () => onEditQuote(quote.id) },
                                { label: "Duplicate quote", onSelect: () => setDupQuote({ ...quote, clientName: doc.clientName }) },
                                { label: "Copy client link", hidden: !quote.public_token, onSelect: () => { navigator.clipboard.writeText(publicQuoteUrl(quote.public_token)); toast({ title: "Link copied! 🔗" }); } },
                                { label: "Share on WhatsApp", hidden: !quote.public_token, onSelect: () => {
                                  const msg = `Hi ${doc.clientName || "there"}, your ${doc.kind} ${doc.ref} for ${formatZAR(doc.total)} is ready. View it here: ${publicQuoteUrl(quote.public_token)}`;
                                  const digits = String(doc.clientPhone || "").replace(/\D/g, "").replace(/^0/, "27");
                                  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
                                } },
                                { label: "Mark sent", hidden: !canMarkSent || doc.kind !== "estimate" || String(quote.status || "").toLowerCase() !== "draft" || !!quote.archived_at, onSelect: () => setMarkOne(quote.id) },
                                ...staffActions.itemsFor(quote),
                                ...deleteArchive.itemsFor(quote),
                                { label: quote.status === "accepted" ? "Convert to invoice" : "Convert to invoice (without client acceptance)", hidden: quote.status === "declined" || quote.status === "expired" || (quote.status !== "accepted" && !canInvoiceUnaccepted), disabled: converting === quote.id, onSelect: () => { if (quote.status !== "accepted" && !window.confirm("The client has not accepted this quote. Create a full invoice for the company anyway?")) return; handleConvertToInvoice(quote.id); }, separatorBefore: true },
                                { label: "Open client", hidden: !quote.customer_id, onSelect: () => navigate(`/admin/customers/${quote.customer_id}`) },
                              ]; };
  return (
    <div className="v8-scope min-h-full bg-background">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3 v8-navy mx-3 mt-3 px-4 py-4 sm:mx-6 sm:px-6">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Estimates and Proposals
            <HelpTip title="Estimates and Proposals" side="bottom">
              An <strong>Estimate</strong> is a simple list of services and costs. A{" "}
              <strong>Proposal</strong> is a visual, section-based document with images and an
              acceptance signature. Once an estimate is <strong>Accepted</strong>, use the green{" "}
              <em>Convert to Invoice</em> icon on the row.
            </HelpTip>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {docs.length} document{docs.length !== 1 ? "s" : ""}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="cta">
              <Plus className="mr-2 h-4 w-4" /> Create New
              <ChevronDown className="ml-2 h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 bg-popover">
            <DropdownMenuItem onClick={onCreateNew}>
              <FileText className="mr-2 h-4 w-4" /> Estimate
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>


      <div className="space-y-5 p-4 sm:p-6">
        {/* Status tabs with counts (design 04). Replaces the four stat cards; old ?status= links still work. */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end" data-testid="quotes-status-tabs">
          <div className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pb-1 lg:border-b lg:border-slate-200 lg:pb-0 dark:lg:border-white/10" role="tablist" aria-label="Quote status">
            {QUOTE_TABS.map((t) => {
              const on = !legacyStatus && !showArchived && tab === t.key;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} data-testid={`quotes-tab-${t.key}`} onClick={() => setTab(t.key)}
                  className={cn("inline-flex min-h-11 shrink-0 items-center gap-2 px-3 text-[14px] font-semibold lg:rounded-none lg:border-b-2 lg:bg-transparent",
                    on ? "rounded-xl bg-[#136386] text-white lg:border-[#29A9E1] lg:text-[#14324d] dark:lg:text-white" : "rounded-xl bg-white text-slate-600 ring-1 ring-slate-200 lg:border-transparent lg:ring-0 dark:bg-card dark:text-slate-300 dark:ring-white/10")}>
                  {t.label}
                  <span className={cn("rounded-md px-1.5 text-[12px] tabular-nums", on ? "bg-white/10 lg:bg-sky-100 lg:text-[#157098]" : "bg-slate-100 dark:bg-white/10")}>{tabCounts[t.key]}</span>
                </button>
              );
            })}
          </div>
          <div className="inline-flex shrink-0 self-start rounded-xl bg-white p-1 ring-1 ring-slate-200 dark:bg-card dark:ring-white/10" role="group" aria-label="Whose quotes" data-testid="quotes-who">
            {([false, true] as const).map((v) => (
              <button key={String(v)} type="button" aria-pressed={mine === v} onClick={() => setMine(v)}
                className={cn("min-h-11 rounded-lg px-4 text-[14px] font-semibold lg:min-h-9", mine === v ? "bg-[#136386] text-white" : "text-slate-600 dark:text-slate-300")}>
                {v ? "My quotes" : "Everyone"}
              </button>
            ))}
          </div>
        </div>

        {selectedDocs.length >= 1 && (
          <QuotePdfSelectionBar
            selectedCount={selectedDocs.length}
            quoteCount={selectedEstimates.length}
            proposalNote={selectedDocs.some((d) => d.kind !== "estimate") ? "Proposals are left out of the PDF" : null}
            bundleBlock={selectedDocs.length >= 2 ? bundleBlock : null}
            busy={bulkPdf.busy}
            progress={bulkPdf.progress}
            problem={bulkPdf.problem}
            onDownload={() => void bulkPdf.download(selectedEstimates.map((d) => ({
              id: d.id,
              ref: d.ref || null,
              customerName: d.clientName || d.raw?.customer_name || null,
            })))}
            onCancel={bulkPdf.cancel}
            sendTogether={selectedDocs.length >= 2 ? (
              <Button size="sm" disabled={!!bundleBlock || bulkPdf.busy} onClick={() => setBundleOpen(true)} className="min-h-11 bg-[#F7941D] hover:bg-[#e08310] text-white">
                <Mail className="mr-2 h-4 w-4" /> Send together
              </Button>
            ) : null}
            extra={(
              <>
                {canMarkSent && (
                  <span className="inline-flex" title={bulkMarkSentDisabledHint(markSplit.mark.length, markSplit.already, markSplit.other)} data-testid="quotes-mark-sent-wrap">
                    <Button
                      type="button"
                      size="sm"
                      data-testid="quotes-mark-sent"
                      disabled={markSplit.mark.length === 0 || markBusy}
                      title={bulkMarkSentDisabledHint(markSplit.mark.length, markSplit.already, markSplit.other)}
                      className="min-h-11 bg-[#C2410C] text-white hover:bg-[#9a3412]"
                      onClick={() => { if (markSplit.mark.length === 0) return; setMarkChannel("email"); setMarkOpen(true); }}
                    >
                      Mark sent
                    </Button>
                  </span>
                )}
                <Button type="button" size="sm" variant="outline" data-testid="quotes-clear-selection" className="min-h-11 border-white/70 bg-white text-[#14324d] hover:bg-white/90" onClick={() => setSelected([])}>
                  Clear
                </Button>
              </>
            )}
          />
        )}
        <SendQuotesTogetherDialog open={bundleOpen} onOpenChange={setBundleOpen} quoteIds={selectedDocs.map((d) => d.id)} onSent={() => setSelected([])} />

        {canDeleteDocs && selectedDrafts.length > 0 && (
          <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2">
            <p className="text-sm text-muted-foreground">
              {selectedDrafts.length} draft{selectedDrafts.length !== 1 ? "s" : ""} selected
            </p>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleting}
              onClick={() => setPendingDelete(selectedDrafts)}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Delete drafts
            </Button>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-auto sm:min-w-[300px] sm:flex-1" data-testid="quotes-search-wrap">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search estimates and proposals..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(["all", "estimate", "proposal"] as const).map((t) => (
              <Button
                key={t}
                variant={typeFilter === t ? "default" : "outline"}
                size="sm"
                onClick={() => setTypeFilter(t)}
                className="text-xs capitalize"
              >
                {t === "all" ? "All types" : `${t}s`}
              </Button>
            ))}
          </div>
          <Button
            variant={showArchived ? "default" : "outline"}
            size="sm"
            onClick={() => setStatusFilter(showArchived ? "all" : "archived")}
            className="min-h-11 text-xs lg:min-h-9"
            data-testid="quotes-status-archived"
          >
            Archived
          </Button>
        </div>

        {docs.length > 0 && (
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-foreground" data-testid="quotes-select-all">
            <Checkbox
              data-no-min
              checked={allSelected ? true : selected.length > 0 ? "indeterminate" : false}
              onCheckedChange={(v) => setSelected(v === true ? docs.map((d) => d.id) : [])}
              aria-label="Select all visible"
            />
            Select all visible
          </label>
        )}

        <FilterChips
          shown={docs.length}
          chips={[
            ...(qf.status.length ? [{ key: "status", label: `Status: ${qf.status.join(", ")}` }] : []),
            ...(qf.type ? [{ key: "type", label: qf.type === "estimate" ? "Estimates" : "Proposals" }] : []),
            ...(qf.period ? [{ key: "period", label: qf.period === "today" ? "Today" : /d$/.test(qf.period) ? `Last ${qf.period.replace("d", "")} days` : qf.period }] : []),
          ]}
          onClear={(k) => setSearchParams((p) => clearParams(p, [k]))}
          onClearAll={() => setSearchParams((p) => clearParams(p, ["status", "type", "period"]))}
        />

        {/* Table */}
        {isLoading ? (
          <ListSkeleton rows={5} />
        ) : docs.length === 0 ? (
          (() => { const e = quotesEmptyCopy({ search, archived: showArchived, tab: legacyStatus ? "all" : tab, mine, total: statBase.length });
            const act = e.action === "create" ? onCreateNew : e.action === "clear-search" ? () => setSearch("") : e.action === "everyone" ? () => setMine(false)
              : () => { setStatusFilter("all"); setTab("all"); };
            return (
              <EmptyState testId="quotes-empty-state" icon={<FileText className="h-5 w-5" />} title={e.title} why={e.why}
                action={e.actionLabel ? <button type="button" onClick={act} data-testid="quotes-empty" className={emptyActionClass + (e.action === "create" ? " bg-[#C2410C] text-white" : " bg-white text-[#14324d] ring-1 ring-slate-200")}>{e.actionLabel}</button> : null} />
            ); })()
        ) : (
          <>
          <div className="space-y-2 lg:hidden" data-testid="quotes-list-cards">
            {docs.map((doc) => {
              const stage = quoteStageProgress({
                status: doc.status,
                sent_at: doc.raw?.sent_at,
                viewed_at: doc.raw?.viewed_at,
                accepted_at: doc.raw?.accepted_at,
                variation_job_id: doc.raw?.variation_job_id,
              });
              const next = quoteNextStep(doc);
              const accent = cardAccent({ selected: selected.includes(doc.id), urgent: next.overdue });
              return (
              <div key={`${doc.kind}-${doc.id}`}>
              <ListCard onOpen={() => openDoc(doc)}
                accent={accent}
                bar={<ProportionalDataBar percent={stage.percent} label={stage.label} ariaLabel={stage.ariaLabel} accent={accent} />}
                leading={<span className="flex h-11 w-11 items-center justify-center"><Checkbox data-no-min checked={selected.includes(doc.id)} onCheckedChange={() => toggleOne(doc.id)} aria-label={`Select ${doc.ref || ""}`} /></span>}
                title={doc.clientName || "No customer"}
                chip={<span className="inline-flex flex-wrap items-center gap-1"><StatusPill status={doc.status} /><DraftNeedsChip needs={draftNeeds[doc.id]} /></span>}
                amount={formatZAR(doc.total)}
                date={[doc.ref || "Draft", shortDate(doc.created_at), unitBriefs[doc.id]?.head, unitBriefs[doc.id]?.sizes].filter(Boolean).join(" · ")}
                trailing={<div className="flex items-center">
                  {doc.kind === "estimate" && <RowMenu items={[...menuFor(doc), { label: "Delete draft", hidden: !canDeleteDocs || doc.status !== "draft" || !!(doc as any).archived, destructive: true, separatorBefore: true, onSelect: () => setPendingDelete([doc]) }]} />}
                  {canDeleteDocs && doc.kind !== "estimate" && doc.status === "draft" && <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setPendingDelete([doc])} title="Delete draft"><Trash2 className="h-4 w-4" /></Button>}
                </div>} />
              <p className={cn("px-3 pt-1 text-[13px]", next.overdue ? "font-semibold text-[#C2410C]" : "text-muted-foreground")} data-testid="quote-card-next-step">Next step: {next.text}</p>
              {(changeMsgs as Record<string, string>)[doc.id] && <span title={(changeMsgs as Record<string, string>)[doc.id]} className="ml-3 mt-1 inline-block rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">Changes requested</span>}
              {(pendingRevs as Record<string, any>)[doc.id] && <div className="px-3"><ClientRevisionActions revision={(pendingRevs as Record<string, any>)[doc.id]} /></div>}
              </div>
            ); })}
          </div>
          <Card className="hidden overflow-hidden shadow-sm lg:block">
            {/* Compact at >=1024px (Johan 27 Oct): tighter padding so every column fits without sideways scroll. */}
            <div className="overflow-x-auto [&_th]:px-2 [&_td]:px-2 [&_td]:py-2 [&_th:first-child]:pl-3 [&_td:first-child]:pl-3" data-testid="quotes-list-table">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        data-no-min
                        checked={allSelected}
                        onCheckedChange={toggleAll}
                        aria-label="Select all visible"
                      />
                    </TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Next step</TableHead>
                    <TableHead className="hidden xl:table-cell">Date</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    {profit.full && <TableHead className="text-right whitespace-nowrap">Sell ex VAT</TableHead>}
                    {profit.full && <TableHead className="text-right">Cost</TableHead>}
                    {profit.show && <TableHead className="text-right whitespace-nowrap" title={profit.full ? "Rep commission" : "My commission"}>{profit.full ? "Rep comm." : "My comm."}</TableHead>}
                    {profit.full && <TableHead className="text-right whitespace-nowrap">Profit</TableHead>}
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {docs.map((doc) => {
                    const quote = doc.raw;
                    const stage = quoteStageProgress({
                      status: doc.status,
                      sent_at: doc.raw?.sent_at,
                      viewed_at: doc.raw?.viewed_at,
                      accepted_at: doc.raw?.accepted_at,
                      variation_job_id: doc.raw?.variation_job_id,
                    });
                    const next = quoteNextStep(doc);
                    const accent = cardAccent({ selected: selected.includes(doc.id), urgent: next.overdue });
                    return (
                      <TableRow key={`${doc.kind}-${doc.id}`} className="cursor-pointer" data-accent={accent || undefined} onClick={() => openDoc(doc)}>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <label className="flex h-11 w-11 items-center justify-center" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              data-no-min
                              checked={selected.includes(doc.id)}
                              onCheckedChange={() => toggleOne(doc.id)}
                              aria-label={`Select ${doc.ref || ""}`}
                            />
                          </label>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px text-[10px] font-semibold capitalize leading-4 text-muted-foreground">
                            {doc.kind === "proposal" ? (
                              <FileSignature className="h-3 w-3" />
                            ) : (
                              <FileText className="h-3 w-3" />
                            )}
                            {doc.kind}
                          </span>
                        </TableCell>
                        <TableCell
                          className={
                            doc.kind === "estimate"
                              ? "whitespace-nowrap font-mono text-sm font-bold text-primary"
                              : "max-w-[180px] truncate text-sm font-semibold text-primary"
                          }
                        >
                          {doc.ref || <span className="text-xs text-warning">No number – draft</span>}
                          {unitBriefs[doc.id] && (
                            <span className="block max-w-[130px] font-sans text-[11px] font-normal leading-tight text-muted-foreground" title={[unitBriefs[doc.id].head, unitBriefs[doc.id].sizes].filter(Boolean).join(" · ")} data-testid="quote-unit-brief">
                              <span className="block truncate">{unitBriefs[doc.id].head}</span>
                              {unitBriefs[doc.id].sizes && <span className="block truncate">{unitBriefs[doc.id].sizes}</span>}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="min-w-[130px] max-w-[220px]">
                          <p className="line-clamp-2 break-words text-sm leading-snug text-foreground" title={doc.clientName || undefined}>
                            {doc.clientName || "No customer"}
                          </p>
                          <p className="truncate text-[11px] leading-tight text-muted-foreground">
                            {doc.clientPhone || ""}
                          </p>
                        </TableCell>
                        <TableCell>
                          <StatusPill status={doc.status} />
                          <div className="mt-1.5 max-w-[160px]">
                            <ProportionalDataBar percent={stage.percent} label={stage.label} ariaLabel={stage.ariaLabel} accent={accent} ticks={false} />
                          </div>
                          <span className="ml-1 align-middle"><DraftNeedsChip needs={draftNeeds[doc.id]} /></span>
                          {doc.kind === "estimate" && <SentManuallyBadge doc={doc.raw as any} className="ml-1 align-middle" />}
                          {(changeMsgs as Record<string, string>)[doc.id] && (
                            <span title={(changeMsgs as Record<string, string>)[doc.id]} className="ml-1 inline-block rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white align-middle">Changes requested</span>
                          )}
                          {(pendingRevs as Record<string, any>)[doc.id] && <ClientRevisionActions revision={(pendingRevs as Record<string, any>)[doc.id]} />}
                        </TableCell>
                        <TableCell className="min-w-[150px] max-w-[200px]" data-testid="quote-next-step">
                          {(() => { const n = quoteNextStep(doc); return (<>
                            <div className={cn("text-[13px] font-semibold leading-tight", n.overdue ? "text-[#C2410C]" : "text-foreground")}>{n.text}</div>
                            {n.sub && <div className="text-xs text-muted-foreground">{n.sub}</div>}
                          </>); })()}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap text-xs text-muted-foreground xl:table-cell">
                          <span title={new Date(doc.created_at).toLocaleDateString("en-ZA")}>{shortDate(doc.created_at)}</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-bold text-foreground">
                          {formatZAR(doc.total)}
                        </TableCell>
                        {profit.show && (() => {
                          const r = doc.kind === "estimate" ? profit.map[doc.id] : undefined;
                          const gap = r ? costedLabel(r) : null;
                          const none = !r || r.lines_costed === 0;
                          const cell = "whitespace-nowrap text-right text-[13px] tabular-nums";
                          const warn = <span className="text-xs font-medium text-amber-600 dark:text-amber-300" data-testid="costed-label">{gap}</span>;
                          return (
                            <>
                              {profit.full && <TableCell className={cell}>{r?.sell_ex_vat != null ? formatZAR(r.sell_ex_vat) : "—"}</TableCell>}
                              {profit.full && <TableCell className={cell}>{!r ? "—" : none ? warn : <>{formatZAR(r.cost ?? 0)}{gap && <div>{warn}</div>}</>}</TableCell>}
                              <TableCell className={cell}>{!r ? "—" : none ? warn : formatZAR(r.commission ?? 0)}</TableCell>
                              {profit.full && <TableCell className={`${cell} font-semibold`}>{!r ? "—" : none ? warn : <>{formatZAR(r.company_profit ?? 0)}{gap && <div>{warn}</div>}</>}</TableCell>}
                            </>
                          );
                        })()}
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            {doc.kind === "estimate" && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => {
                                    onEditQuote(quote.id);
                                    toast({ title: "Open the quote to download PDF" });
                                  }}
                                  title="Download PDF"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </Button>
                                {quote.status === "accepted" && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-brand-green hover:text-brand-green"
                                    onClick={() => handleConvertToInvoice(quote.id)}
                                    disabled={converting === quote.id}
                                    title="Convert to Invoice"
                                  >
                                    {converting === quote.id ? (
                                      <Spinner size="xs" />
                                    ) : (
                                      <FileCheck2 className="h-3.5 w-3.5" />
                                    )}
                                  </Button>
                                )}
                              </>
                            )}
                            {quote.public_token && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => {
                                    navigator.clipboard.writeText(
                                      publicQuoteUrl(quote.public_token),
                                    );
                                    toast({ title: "Link copied! 🔗" });
                                  }}
                                  title="Copy client link"
                                >
                                  <Link2 className="h-3.5 w-3.5" />
                                </Button>
                                <WhatsAppShareButton
                                  phone={doc.clientPhone}
                                  message={`Hi ${doc.clientName || "there"}, your ${doc.kind} ${doc.ref} for ${formatZAR(doc.total)} is ready. View it here: ${publicQuoteUrl(quote.public_token)}`}
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                />
                              </>
                            )}
                            {doc.kind === "estimate" && (
                              <RowMenu items={menuFor(doc)} />
                            )}
                            {canDeleteDocs && doc.status === "draft" && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={() => setPendingDelete([doc])}
                                title="Delete draft"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>

              </Table>
            </div>
          </Card>
          </>
        )}
      </div>

      {bulkPdf.portal}
      <BulkMarkSentDialog
        open={markOpen}
        onOpenChange={setMarkOpen}
        markCount={markSplit.mark.length}
        already={markSplit.already}
        other={markSplit.other}
        channel={markChannel}
        onChannel={setMarkChannel}
        busy={markBusy}
        onConfirm={() => void confirmMarkSent()}
        testId="quotes-mark-dialog"
      />
      {markOne && (
        <MarkSentManuallyButton
          anyRole
          hideTrigger
          forceOpen
          kind="quote"
          id={markOne}
          status="draft"
          onDone={() => { setMarkOne(null); refreshMarked(); }}
          onForceClose={() => setMarkOne(null)}
        />
      )}
      {staffActions.dialogs}
      {deleteArchive.dialogs}
      {dupQuote && (
        <QuoteClientDialog open onOpenChange={(o) => !o && setDupQuote(null)} mode="duplicate"
          quoteId={dupQuote.id} quoteNumber={dupQuote.quote_number} currentCustomerId={dupQuote.customer_id}
          currentCustomerName={dupQuote.clientName}
          onDone={(r) => { qc.invalidateQueries(); onEditQuote(r.quoteId); }} />
      )}
      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {pendingDelete?.length ?? 0} draft
              {(pendingDelete?.length ?? 0) !== 1 ? "s" : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the selected draft documents and their line items. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                if (pendingDelete) performDelete(pendingDelete as any);
              }}
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default QuotesList;
