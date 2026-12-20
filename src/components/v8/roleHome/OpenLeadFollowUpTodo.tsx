import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { renderSignatureHtml } from "@/lib/emailSignature";
import { dueOpenLeadFollowUps, followUpDraft, sentAgoLabel } from "@/lib/openLeadNext";
import type { OpenLeadRow } from "@/lib/yardView";
import { Glass } from "./chrome";
import "./openLeadsGrouped.css";

export type FollowUpSend = (row: OpenLeadRow, draft: { subject: string; body: string; to: string }) => Promise<{ ok: boolean; detail: string }>;

/** Daily to-do for quote follow-ups that are due. Nothing is emailed until Send. */
export function OpenLeadFollowUpTodo({
  rows,
  now = new Date(),
  preview = false,
  onSend,
  onLoadEmail,
}: {
  rows: OpenLeadRow[];
  now?: Date;
  preview?: boolean;
  onSend?: FollowUpSend;
  onLoadEmail?: (row: OpenLeadRow) => Promise<string | null>;
}) {
  const due = dueOpenLeadFollowUps(rows, now);
  const [open, setOpen] = useState<OpenLeadRow | null>(preview && due[0] ? due[0] : null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!preview || !due[0]) return;
    const draft = followUpDraft(due[0], now);
    setOpen(due[0]);
    setSubject(draft.subject);
    setBody(draft.body);
    setTo("client@example.com");
  }, [preview]);
  const start = async (row: OpenLeadRow) => {
    const draft = followUpDraft(row, now);
    setSubject(draft.subject);
    setBody(draft.body);
    setNote(null);
    setOpen(row);
    const email = onLoadEmail ? await onLoadEmail(row) : null;
    setTo(email || "");
  };

  if (due.length === 0) return null;
  return (
    <Glass testId="open-lead-followup-todo">
      <div className="rh-head">
        <h2>Follow-ups due today</h2>
        <span className="rh-count" data-testid="open-lead-followup-count">{due.length}</span>
      </div>
      <p className="rh-muted">Nothing is emailed until you press Send. Not now leaves the item here.</p>
      {due.map((row) => (
        <button key={row.id} type="button" className="ol-followup-item" data-testid="open-lead-followup-item" onClick={() => void start(row)}>
          <b>{row.customer}</b>
          <span>{row.quoteRef || "New lead"}</span>
          <span data-testid="open-lead-followup-ago">{row.sentAt ? sentAgoLabel(row.sentAt, now) : "Follow-up due"}</span>
        </button>
      ))}
      <Dialog open={!!open} onOpenChange={(next) => { if (!next && !busy) setOpen(null); }}>
        <DialogContent className="sm:max-w-md overflow-x-hidden" data-testid="open-lead-followup-draft">
          <DialogHeader>
            <DialogTitle>Follow up with {open?.customer}</DialogTitle>
            <DialogDescription>
              Review the draft. The client is emailed only if you press Send. Not now keeps this on the to-do list, and the quote stays Follow-up due.
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-sm font-medium">
            To
            <Input value={to} onChange={(event) => setTo(event.target.value)} data-testid="open-lead-followup-to" placeholder="Client email" />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Subject
            <Input value={subject} onChange={(event) => setSubject(event.target.value)} data-testid="open-lead-followup-subject" />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Message
            <Textarea rows={7} value={body} onChange={(event) => setBody(event.target.value)} data-testid="open-lead-followup-body" />
          </label>
          <div className="ol-followup-signature" data-testid="open-lead-followup-signature" dangerouslySetInnerHTML={{ __html: renderSignatureHtml(null) }} />
          {note && <p className="text-sm font-semibold" data-testid="open-lead-followup-note">{note}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={busy} data-testid="open-lead-followup-not-now" onClick={() => setOpen(null)}>Not now</Button>
            <Button
              type="button"
              className="min-h-11 bg-[#C2410C] text-white hover:bg-[#9a3412]"
              disabled={busy || !to.trim() || !subject.trim() || !body.trim()}
              data-testid="open-lead-followup-send"
              onClick={() => {
                if (!open) return;
                setBusy(true);
                const draft = { subject: subject.trim(), body: body.trim(), to: to.trim() };
                const run = onSend ? onSend(open, draft) : Promise.resolve({ ok: false, detail: "Preview only — nothing was emailed" });
                void run.then((result) => {
                  setNote(result.detail);
                  if (result.ok) setOpen(null);
                }).finally(() => setBusy(false));
              }}
            >
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Glass>
  );
}
