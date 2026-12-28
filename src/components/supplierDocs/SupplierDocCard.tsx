import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { FileText, X, Link2 } from "lucide-react";
import { docTypeLabel, openDocFile, linkDoc, unlinkDoc, attachDocFile, sb, linkDocHouse, pairDocs, searchHouses } from "./api";
import type { PendingDoc } from "@/components/stock/ReceiveSupplierDocDialog";
import JobPicker from "./JobPicker";
import { Link } from "react-router-dom";
import { clientHref, jobHref, supplierHref } from "@/lib/recordLinks";
import { duplicateDocIds, missingFileDocs, suggestDocMatches, suggestDocPairing, isUnlinkedSupplierDoc } from "@/lib/supplierDocHousekeeping";

export default function SupplierDocCard({ doc, onChanged, highlightJobId, canReceive = false, onConfirm, allDocs = [] }: { doc: any; onChanged: () => void; highlightJobId?: string; canReceive?: boolean; onConfirm?: (doc: PendingDoc) => void; allDocs?: any[] }) {
  const { toast } = useToast();
  const [picking, setPicking] = useState(false);
  const [pickingHouse, setPickingHouse] = useState(false);
  const [houses, setHouses] = useState<any[]>([]);
  const run = async (fn: () => Promise<void>) => { try { await fn(); onChanged(); } catch (e: any) { toast({ title: "Failed", description: e?.message, variant: "destructive" }); } };
  const confirm = async () => {
    const { data, error } = await sb.from("supplier_job_document_lines").select("id, line_no, description, model_number, qty, received_at").eq("document_id", doc.id);
    if (error) return toast({ title: "Cannot confirm yet", description: error.message, variant: "destructive" });
    const openLines = (data ?? []).filter((l: any) => !l.received_at);
    if (!openLines.length) return toast({ title: "Already confirmed", description: "Every line on this document is already received." });
    onConfirm?.({
      id: doc.id,
      docType: doc.doc_type,
      docNo: doc.doc_number ?? "",
      poNo: doc.po_number ?? "",
      supplier: doc.suppliers?.name ?? doc.supplier_name ?? "",
      lines: openLines.map((l: any) => ({ line_no: l.line_no, description: l.description ?? "", model_number: l.model_number, qty: Number(l.qty ?? 1), unit_price_excl: null })),
    });
  };
  const supplier = doc.suppliers?.name ?? doc.supplier_name ?? "Supplier";
  const links: any[] = doc.supplier_job_document_links ?? [];
  const lines: any[] = (doc.supplier_job_document_lines ?? []).sort((a: any, b: any) => (a.line_no ?? 0) - (b.line_no ?? 0));
  const companyId = doc.company_id;
  const hkDoc = { ...doc, supplier_name: supplier };
  const unlinked = isUnlinkedSupplierDoc(hkDoc, companyId, links.map((k) => ({ ...k, document_id: doc.id, company_id: companyId })), lines.map((l) => ({ ...l, document_id: doc.id, company_id: companyId })), []);
  const dup = duplicateDocIds(allDocs.length ? allDocs : [doc], companyId).has(doc.id);
  const missing = missingFileDocs([hkDoc], companyId).length > 0;
  const pairSuggest = useMemo(() => suggestDocPairing(hkDoc, allDocs, companyId)[0], [allDocs, companyId, doc.id]);
  const matchSuggest = useMemo(() => suggestDocMatches(hkDoc, lines.map((l) => ({ ...l, document_id: doc.id, company_id: companyId })), [], companyId), [doc.id]);
  void matchSuggest;

  return (
    <div className="rounded-xl border p-3 space-y-2" data-testid="sjd-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium text-sm truncate">{doc.supplier_id ? <Link to={supplierHref(doc.supplier_id)} data-testid="sjd-supplier-link" className="text-[#157098] hover:underline">{supplier}</Link> : supplier} · {docTypeLabel(doc.doc_type)}{doc.doc_number ? ` ${doc.doc_number}` : ""}</div>
          <div className="text-xs text-muted-foreground">{[doc.po_number && `PO ${doc.po_number}`, doc.doc_date && new Date(doc.doc_date).toLocaleDateString("en-ZA")].filter(Boolean).join(" · ") || "No date"}{doc.source === "assistant" ? " · added by WALDA (bot)" : ""}</div>
          <div className="flex flex-wrap gap-1 mt-1">
            {unlinked && <Badge variant="outline" className="text-amber-700 border-amber-500" data-testid="sjd-unlinked">Unlinked</Badge>}
            {dup && <Badge variant="outline" data-testid="sjd-duplicate">Duplicate number</Badge>}
            {missing && <Badge variant="outline" data-testid="sjd-missing-file">Missing file</Badge>}
            {doc.paired_document_id && <Badge variant="secondary" data-testid="sjd-paired">Paired</Badge>}
          </div>
        </div>
        {doc.storage_path && <Button size="sm" variant="outline" onClick={() => run(() => openDocFile(doc.storage_path))}><FileText className="h-4 w-4 mr-1" />Open</Button>}
        {!doc.storage_path && <label className="inline-flex"><input type="file" accept="application/pdf,image/*" className="hidden" data-testid="sjd-attach" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(() => attachDocFile(doc, f)); }} /><span className="cursor-pointer text-xs border rounded-md px-2 py-1 inline-flex items-center"><FileText className="h-4 w-4 mr-1" />Attach file</span></label>}
      </div>
      {lines.length > 0 && (
        <ul className="text-xs space-y-0.5">
          {lines.map((l) => (
            <li key={l.id} className={l.job_id && l.job_id === highlightJobId ? "font-medium" : "text-muted-foreground"}>
              {Number(l.qty ?? 1)}× {l.model_number ?? l.description ?? "Unit"}{l.serial_number ? ` · S/N ${l.serial_number}` : ""}{l.unit_detail_id ? " · on unit record" : ""}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        {links.map((k) => (
          <Badge key={k.id} variant={k.status === "suggested" ? "outline" : "secondary"} className={`gap-1 ${k.status === "suggested" ? "border-amber-500 text-amber-700" : ""}`}>
            {k.customer_id ? <Link to={clientHref(k.customer_id)} data-testid="sjd-client-link" className="hover:underline">{k.customers?.name ?? "Client"}</Link> : (k.customers?.name ?? (k.project_house_id ? "House" : "Client"))}
            {k.jobs?.title ? <>{" · "}{k.job_id ? <Link to={jobHref(k.job_id)} data-testid="sjd-job-link" className="hover:underline">{k.jobs.title}</Link> : k.jobs.title}</> : ""}
            {k.project_house_id ? " · House" : ""}
            <button type="button" aria-label="Remove link" onClick={() => run(() => unlinkDoc(k.id))}><X className="h-3 w-3" /></button>
          </Badge>
        ))}
        {!picking && <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setPicking(true)}><Link2 className="h-3 w-3 mr-1" />Link job</Button>}
        {!pickingHouse && <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" data-testid="sjd-link-house" onClick={() => { setPickingHouse(true); void searchHouses(companyId, doc.po_number || "").then(setHouses); }}>Link house</Button>}
        {canReceive && onConfirm && (doc.doc_type === "delivery_note" || doc.doc_type === "supplier_invoice") && (
          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" data-testid="sjd-confirm" onClick={() => { void confirm(); }}>Confirm</Button>
        )}
        {pairSuggest && (
          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" data-testid="sjd-pair" onClick={() => run(() => pairDocs(doc.id, pairSuggest.id))}>
            Pair with {pairSuggest.doc_type === "delivery_note" ? "delivery note" : "supplier invoice"} {pairSuggest.doc_number || ""}
          </Button>
        )}
      </div>
      {picking && <JobPicker companyId={doc.company_id} exclude={links.map((k) => k.job_id)} onPick={(j) => { setPicking(false); run(() => linkDoc(doc.id, j.id, null)); }} />}
      {pickingHouse && (
        <div className="max-h-40 overflow-auto rounded-md border divide-y" data-testid="sjd-house-picker">
          {houses.map((h) => (
            <button type="button" key={h.id} className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onClick={() => { setPickingHouse(false); run(() => linkDocHouse(doc.id, h.id)); }}>
              House {h.house_no}{h.po_number ? ` · PO ${h.po_number}` : ""}
            </button>
          ))}
          {!houses.length && <div className="px-3 py-2 text-xs text-muted-foreground">No houses found</div>}
        </div>
      )}
    </div>
  );
}
