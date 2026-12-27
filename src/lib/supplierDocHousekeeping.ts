/** Supplier-document housekeeping: unlinked, duplicates, missing files, pairing, suggested matches. */
import { isUnitDocType } from "@/lib/unitDocGate";

export type HousekeepingDoc = {
  id: string;
  company_id: string;
  supplier_id?: string | null;
  supplier_name?: string | null;
  doc_type: string;
  doc_number?: string | null;
  po_number?: string | null;
  doc_date?: string | null;
  storage_path?: string | null;
  file_name?: string | null;
  paired_document_id?: string | null;
};

export type HousekeepingLink = {
  document_id: string;
  company_id: string;
  job_id?: string | null;
  project_house_id?: string | null;
  customer_id?: string | null;
  quote_id?: string | null;
  status?: string | null;
};

export type HousekeepingLine = {
  document_id: string;
  company_id: string;
  job_id?: string | null;
  stock_item_id?: string | null;
  model_number?: string | null;
  serial_number?: string | null;
  description?: string | null;
};

export type HousekeepingIntake = {
  company_id: string;
  supplier_document_id?: string | null;
  job_id?: string | null;
  project_house_id?: string | null;
};

export type MatchTarget = {
  kind: "job" | "house" | "stock";
  id: string;
  company_id: string;
  label: string;
  customer_name?: string | null;
  po_number?: string | null;
  models?: string[];
  serials?: string[];
};

const UNITISH = ["delivery_note", "supplier_invoice"];

function inCompany<T extends { company_id: string }>(rows: T[], companyId: string): T[] {
  return rows.filter((r) => r.company_id === companyId);
}

export function docHasJobOrHouseLink(docId: string, companyId: string, links: HousekeepingLink[], lines: HousekeepingLine[]): boolean {
  const confirmed = inCompany(links, companyId).filter((l) => l.document_id === docId && (!l.status || l.status === "confirmed"));
  if (confirmed.some((l) => l.job_id || l.project_house_id)) return true;
  return inCompany(lines, companyId).some((l) => l.document_id === docId && !!l.job_id);
}

export function docHasStockLink(docId: string, companyId: string, lines: HousekeepingLine[], intakes: HousekeepingIntake[]): boolean {
  if (inCompany(lines, companyId).some((l) => l.document_id === docId && !!l.stock_item_id)) return true;
  return inCompany(intakes, companyId).some((i) => i.supplier_document_id === docId);
}

/** Delivery notes and supplier invoices with neither a job/house link nor a stock link. */
export function isUnlinkedSupplierDoc(
  doc: HousekeepingDoc,
  companyId: string,
  links: HousekeepingLink[],
  lines: HousekeepingLine[],
  intakes: HousekeepingIntake[],
): boolean {
  if (doc.company_id !== companyId) return false;
  if (!UNITISH.includes(doc.doc_type)) return false;
  return !docHasJobOrHouseLink(doc.id, companyId, links, lines) && !docHasStockLink(doc.id, companyId, lines, intakes);
}

export function unlinkedSupplierDocs(
  docs: HousekeepingDoc[],
  companyId: string,
  links: HousekeepingLink[],
  lines: HousekeepingLine[],
  intakes: HousekeepingIntake[],
): HousekeepingDoc[] {
  return inCompany(docs, companyId).filter((d) => isUnlinkedSupplierDoc(d, companyId, links, lines, intakes));
}

export function missingFileDocs(docs: HousekeepingDoc[], companyId: string): HousekeepingDoc[] {
  return inCompany(docs, companyId).filter((d) => !d.storage_path);
}

/** Same company, supplier, and document number (blank numbers ignored). */
export function duplicateDocGroups(docs: HousekeepingDoc[], companyId: string): HousekeepingDoc[][] {
  const groups = new Map<string, HousekeepingDoc[]>();
  for (const d of inCompany(docs, companyId)) {
    const num = String(d.doc_number || "").trim().toLowerCase();
    if (!num) continue;
    const supplier = String(d.supplier_id || d.supplier_name || "").trim().toLowerCase();
    const key = `${supplier}::${num}`;
    groups.set(key, [...(groups.get(key) || []), d]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export function duplicateDocIds(docs: HousekeepingDoc[], companyId: string): Set<string> {
  return new Set(duplicateDocGroups(docs, companyId).flatMap((g) => g.map((d) => d.id)));
}

function norm(s: string | null | undefined): string {
  return String(s || "").trim().toLowerCase();
}

export function suggestDocMatches(
  doc: HousekeepingDoc,
  lines: HousekeepingLine[],
  targets: MatchTarget[],
  companyId: string,
): MatchTarget[] {
  if (doc.company_id !== companyId) return [];
  const docLines = inCompany(lines, companyId).filter((l) => l.document_id === doc.id);
  const models = new Set(docLines.map((l) => norm(l.model_number)).filter(Boolean));
  const serials = new Set(docLines.map((l) => norm(l.serial_number)).filter(Boolean));
  const po = norm(doc.po_number);
  const scored = inCompany(targets, companyId).map((t) => {
    let score = 0;
    if (po && norm(t.po_number) === po) score += 5;
    if (t.models?.some((m) => models.has(norm(m)))) score += 3;
    if (t.serials?.some((s) => serials.has(norm(s)))) score += 4;
    if (t.customer_name && docLines.some((l) => norm(l.description).includes(norm(t.customer_name)))) score += 2;
    return { t, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.map((x) => x.t);
}

/** Pair a delivery note with a supplier invoice by supplier + PO / date. */
export function suggestDocPairing(doc: HousekeepingDoc, others: HousekeepingDoc[], companyId: string): HousekeepingDoc[] {
  if (doc.company_id !== companyId) return [];
  if (doc.doc_type !== "delivery_note" && doc.doc_type !== "supplier_invoice") return [];
  const want = doc.doc_type === "delivery_note" ? "supplier_invoice" : "delivery_note";
  const supplier = norm(doc.supplier_id || doc.supplier_name);
  const po = norm(doc.po_number);
  const day = String(doc.doc_date || "").slice(0, 10);
  return inCompany(others, companyId)
    .filter((o) => o.id !== doc.id && o.doc_type === want && !o.paired_document_id)
    .map((o) => {
      let score = 0;
      if (supplier && norm(o.supplier_id || o.supplier_name) === supplier) score += 3;
      if (po && norm(o.po_number) === po) score += 4;
      if (day && String(o.doc_date || "").slice(0, 10) === day) score += 2;
      return { o, score };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.o);
}

export function canPairDocs(a: HousekeepingDoc, b: HousekeepingDoc): boolean {
  if (a.company_id !== b.company_id) return false;
  const types = new Set([a.doc_type, b.doc_type]);
  return types.has("delivery_note") && types.has("supplier_invoice");
}

export function unitDocTypeForGate(docType: string): boolean {
  return isUnitDocType(docType);
}
