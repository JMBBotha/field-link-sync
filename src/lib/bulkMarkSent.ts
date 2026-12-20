/**
 * Bulk "mark sent" uses the same mark_document_sent call as one quote.
 * Draft quotes are marked. Already sent, viewed, accepted, or paid are skipped.
 * Anything else (declined, archived, a proposal, a lead with no quote) is skipped too.
 * The server still checks company, role, and draft status on every call.
 */

export type MarkSentTarget = {
  /** Quote id passed to mark_document_sent. Empty when the row has no quote. */
  id: string;
  status?: string | null;
  /** "quote" / "estimate" can be marked. Other kinds are skipped. */
  kind?: string | null;
  archived?: boolean | null;
  label?: string | null;
};

export type SkipClass = "mark" | "already" | "other";

const ALREADY = new Set(["sent", "viewed", "accepted", "paid"]);

export function classifySkip(row: MarkSentTarget): SkipClass {
  const kind = String(row.kind || "quote").toLowerCase();
  const quote = kind === "quote" || kind === "estimate";
  const status = String(row.status || "").toLowerCase();
  if (!quote || !row.id || row.archived) return "other";
  if (status === "draft") return "mark";
  if (ALREADY.has(status)) return "already";
  return "other";
}

export function splitMarkSent<T extends MarkSentTarget>(rows: T[]): { mark: T[]; skipped: T[]; already: number; other: number } {
  const mark: T[] = [];
  const skipped: T[] = [];
  let already = 0;
  let other = 0;
  for (const row of rows) {
    const kind = classifySkip(row);
    if (kind === "mark") mark.push(row);
    else {
      skipped.push(row);
      if (kind === "already") already += 1;
      else other += 1;
    }
  }
  return { mark, skipped, already, other };
}

export function skipSentence(already: number, other: number): string {
  const n = already + other;
  if (n <= 0) return "";
  if (other === 0) return `${n} already sent, accepted, or paid ${n === 1 ? "was" : "were"} skipped.`;
  if (already === 0) return `${n} not a draft ${n === 1 ? "was" : "were"} skipped.`;
  return `${already} already sent, accepted, or paid and ${other} not a draft were skipped.`;
}

/** Tooltip on the bulk "Mark sent" button when none of the selected quotes can be marked. */
export function bulkMarkSentDisabledHint(markCount: number, already: number, other: number): string | undefined {
  if (markCount > 0) return undefined;
  if (already + other === 0) return "Select a draft quote to mark it as sent.";
  if (other === 0) return "None of the selected quotes are drafts. They are already sent, accepted, or paid.";
  if (already === 0) return "None of the selected quotes are drafts, so none can be marked as sent.";
  return "None of the selected quotes are drafts. They are already sent, accepted, or paid, or cannot be marked.";
}

export function markSentDialogCopy(markCount: number, already: number, other: number): { title: string; body: string } {
  if (markCount <= 0) {
    return {
      title: "Nothing to mark as sent",
      body: bulkMarkSentDisabledHint(0, already, other) || "None of the selected quotes can be marked as sent.",
    };
  }
  const noun = markCount === 1 ? "quote" : "quotes";
  const skip = skipSentence(already, other);
  return {
    title: `Mark ${markCount} ${noun} as sent?`,
    body: skip ? `This doesn't email the client. ${skip}` : "This doesn't email the client.",
  };
}

export function bulkMarkSentResultCopy(marked: number, already: number, other: number, failed: number): { title: string; description: string; ok: boolean } {
  const skip = skipSentence(already, other);
  if (marked === 0 && failed === 0) {
    return { title: "None marked as sent", description: skip || "Nothing selected was a draft.", ok: false };
  }
  const title = failed
    ? `${marked} marked as sent, ${failed} could not be marked`
    : `${marked} ${marked === 1 ? "quote" : "quotes"} marked as sent`;
  const description = ["Nothing was emailed.", skip, failed ? "The ones that failed are still drafts." : ""].filter(Boolean).join(" ");
  return { title, description, ok: failed === 0 };
}

export type MarkSentRpcArgs = { p_kind: "quote"; p_id: string; p_channel: string; p_note: null };
export type MarkSentRpc = (args: MarkSentRpcArgs) => Promise<{ error: { message?: string } | null }>;

export type BulkMarkSentResult = {
  marked: string[];
  skipped: number;
  already: number;
  other: number;
  failed: { id: string; label: string; message: string }[];
};

/** One mark_document_sent call per draft, in order, same arguments as Mark as sent. */
export async function runBulkMarkSent(rows: MarkSentTarget[], channel: string, rpc: MarkSentRpc): Promise<BulkMarkSentResult> {
  const split = splitMarkSent(rows);
  const marked: string[] = [];
  const failed: BulkMarkSentResult["failed"] = [];
  for (const row of split.mark) {
    try {
      const { error } = await rpc({ p_kind: "quote", p_id: row.id, p_channel: channel, p_note: null });
      if (error) failed.push({ id: row.id, label: row.label || row.id, message: error.message || "Could not mark as sent" });
      else marked.push(row.id);
    } catch (err) {
      failed.push({ id: row.id, label: row.label || row.id, message: err instanceof Error ? err.message : "Could not mark as sent" });
    }
  }
  return { marked, skipped: split.skipped.length, already: split.already, other: split.other, failed };
}

/** Quote-list row → the same target the skip rule uses. Proposals are not quotes. */
export function listDocToTarget(doc: { id: string; kind: string; status?: string | null; archived?: boolean | null; ref?: string | null }): MarkSentTarget {
  return {
    id: doc.id,
    status: doc.status,
    kind: doc.kind === "estimate" ? "quote" : doc.kind,
    archived: !!doc.archived,
    label: doc.ref || doc.id,
  };
}

export const MARK_SENT_REFRESH_KEYS = ["quotes", "pipeline", "yard-sales", "v7-sidebar-doc-counts", "admin-home-figures", "sales-heartbeat"] as const;

export function invalidateAfterMarkSent(qc: { invalidateQueries: (opts: { queryKey: readonly string[] }) => unknown }) {
  for (const key of MARK_SENT_REFRESH_KEYS) qc.invalidateQueries({ queryKey: [key] });
}
