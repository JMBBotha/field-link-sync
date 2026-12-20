import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BulkMarkSentDialog } from "@/components/documents/BulkMarkSentDialog";
import { bulkSendLine, leadToMarkTarget, markSentSplit, sendableLines, type BulkSendLine } from "@/lib/openLeadBulk";
import { splitMarkSent } from "@/lib/bulkMarkSent";
import { openLeadMarks } from "@/lib/openLeadNext";
import { reasonOk } from "@/lib/quoteDeleteArchive";
import { OPEN_LEAD_STALE_DAYS, type OpenLeadRow } from "@/lib/yardView";
import { OpenLeadNextStep, type OpenLeadPlanChoice } from "./OpenLeadNextStep";
import { groupOpenLeadsByClient } from "@/lib/openLeadGroups";
import { SENT_CHANNELS } from "@/components/documents/MarkSentManually";
import "./openLeadsGrouped.css";
import { Glass } from "./chrome";
import { HomeRowPeek } from "./HomeRowPeek";

export type OpenLeadActions = {
  canArchive?: (row: OpenLeadRow) => boolean;
  onSend?: (row: OpenLeadRow) => void;
  onMarkSent?: (row: OpenLeadRow) => void;
  onArchive?: (row: OpenLeadRow) => void;
  onArchiveStale?: (rows: OpenLeadRow[]) => void;
  onBulkMarkSent?: (drafts: OpenLeadRow[], channel: string, skipped: { already: number; other: number }) => Promise<void> | void;
  onBulkArchive?: (rows: OpenLeadRow[], reason: string) => Promise<void> | void;
  onPlan?: (rows: OpenLeadRow[], choice: OpenLeadPlanChoice) => Promise<void> | void;
  onFollowUpSend?: (row: OpenLeadRow, draft: { subject: string; body: string; to: string }) => Promise<{ ok: boolean; detail: string }>;
  onFollowUpEmail?: (row: OpenLeadRow) => Promise<string | null>;
  prepareBulkSend?: (rows: OpenLeadRow[]) => Promise<BulkSendLine[]>;
  confirmBulkSend?: (lines: BulkSendLine[]) => Promise<{ customer: string; ok: boolean; detail: string }[]>;
  /** Harness: keep this row's menu open for a screenshot. */
  forceMenuId?: string | null;
  /** Harness: start with these rows ticked. */
  initialSelected?: string[];
  /** Harness: open the send review with these lines. Nothing is emailed. */
  previewReview?: BulkSendLine[];
  /** Harness: open the mark-sent question. Nothing is marked. */
  previewMark?: boolean;
  /** Harness: open the next-step choices. Nothing is saved. */
  previewNext?: boolean;
  /** Harness: keep this row's detail card open for a screenshot. */
  forcePeekId?: string | null;
};

/** Quick choices Johan asked for (19 Dec 2026): WhatsApp or PDF downloaded, plus Email which is already standard. */
const MARK_CHANNELS = ["whatsapp", "pdf_downloaded", "email"].map((k) => ({
  k,
  label: k === "pdf_downloaded" ? "PDF (downloaded)" : (SENT_CHANNELS.find((c) => c.k === k)?.label || k),
}));

const SEND_STATUS = new Set(["draft", "sent", "viewed", "expired"]);

function canSend(row: OpenLeadRow): boolean {
  return row.kind === "quote" && !!row.quoteId && SEND_STATUS.has(String(row.docStatus || "draft").toLowerCase());
}

function canMarkSent(row: OpenLeadRow): boolean {
  return row.kind === "quote" && !!row.quoteId && String(row.docStatus || "").toLowerCase() === "draft";
}

export function OpenLeadsCard({ rows, actions, warnDays = OPEN_LEAD_STALE_DAYS }: { rows: OpenLeadRow[]; actions?: OpenLeadActions; warnDays?: number }) {
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [picked, setPicked] = useState<string[]>(actions?.initialSelected || []);
  const [markOpen, setMarkOpen] = useState(!!actions?.previewMark);
  const [channel, setChannel] = useState("email");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState("");
  const [review, setReview] = useState<BulkSendLine[] | null>(actions?.previewReview || null);
  const [results, setResults] = useState<{ customer: string; ok: boolean; detail: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [openClients, setOpenClients] = useState<string[]>([]);
  /** "Mark as sent" channel choice: one draft row id, or "group:<client key>" for all drafts of a client. */
  const [markChoice, setMarkChoice] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const [nextRows, setNextRows] = useState<OpenLeadRow[] | null>(() => {
    if (!actions?.previewNext) return null;
    const picked = rows.filter((row) => (actions.initialSelected || []).includes(row.id));
    return (picked.length ? picked : rows).slice(0, 1);
  });
  const [planning, setPlanning] = useState(false);
  useEffect(() => { if (actions?.initialSelected) setPicked(actions.initialSelected); }, [actions?.initialSelected?.join("|")]);
  const allow = (row: OpenLeadRow) => (actions?.canArchive ? actions.canArchive(row) : true);
  const stale = rows.filter((row) => row.stale && allow(row));
  const selected = rows.filter((row) => picked.includes(row.id));
  const allOn = rows.length > 0 && selected.length === rows.length;
  const split = markSentSplit(selected);
  const sentSplit = splitMarkSent(selected.map(leadToMarkTarget));
  const archivable = selected.filter(allow);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const clearPick = () => setPicked([]);
  const runMark = async () => {
    if (sentSplit.mark.length === 0) return;
    const drafts = split.drafts;
    setBusy(true);
    try {
      await actions?.onBulkMarkSent?.(drafts, channel, { already: sentSplit.already, other: sentSplit.other });
      setMarkOpen(false);
      clearPick();
      if (drafts.length) setNextRows(drafts);
    }
    finally { setBusy(false); }
  };
  const runArchive = async () => {
    setBusy(true);
    try { await actions?.onBulkArchive?.(archivable, archiveReason.trim()); setArchiveOpen(false); clearPick(); }
    finally { setBusy(false); }
  };
  const openReview = async () => {
    setResults(null);
    if (actions?.prepareBulkSend) setReview(await actions.prepareBulkSend(selected));
    else setReview(selected.map((row) => bulkSendLine(row)));
  };
  const runSend = async () => {
    const lines = sendableLines(review || []);
    if (!actions?.confirmBulkSend) { setResults(lines.map((line) => ({ customer: line.customer, ok: false, detail: "Preview only — nothing was emailed" }))); return; }
    setBusy(true);
    try {
      const out = await actions.confirmBulkSend(lines);
      setResults(out);
      clearPick();
    } finally { setBusy(false); }
  };
  const stop = (event: { stopPropagation: () => void; preventDefault?: () => void }) => {
    event.stopPropagation();
  };
  const archiveStale = () => {
    setConfirm(false);
    actions?.onArchiveStale?.(stale);
  };
  const groups = groupOpenLeadsByClient(rows);
  // Harness screenshots and a forced menu/peek open that row's client.
  const forcedId = actions?.forceMenuId || actions?.forcePeekId || null;
  const forcedKey = forcedId ? groups.find((g) => g.rows.some((row) => row.id === forcedId))?.key : undefined;
  const isOpen = (key: string) => openClients.includes(key) || forcedKey === key;
  const toggleClient = (key: string) => setOpenClients((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  const markVia = async (drafts: OpenLeadRow[], ch: string) => {
    if (!drafts.length) return;
    setMarking(true);
    try {
      if (actions?.onBulkMarkSent) await actions.onBulkMarkSent(drafts, ch, { already: 0, other: 0 });
      else if (drafts.length === 1) actions?.onMarkSent?.(drafts[0]);
      if (drafts.length) setNextRows(drafts);
    } finally {
      setMarking(false);
      setMarkChoice(null);
    }
  };
  const savePlan = async (choice: OpenLeadPlanChoice) => {
    if (!nextRows?.length) return;
    setPlanning(true);
    try {
      if (choice.kind === "archiveNow") {
        if (nextRows.length === 1) actions?.onArchive?.(nextRows[0]);
        else await actions?.onBulkArchive?.(nextRows.filter(allow), "Archived from Open leads");
      } else {
        await actions?.onPlan?.(nextRows, choice);
      }
      setNextRows(null);
    } finally {
      setPlanning(false);
    }
  };
  const channelChoice = (id: string, drafts: OpenLeadRow[]) => (
    <div className="ol-mark-choice" role="group" aria-label="How was it sent?" data-testid="open-lead-mark-choice" data-for={id}>
      <span className="ol-mark-q">How was it sent?</span>
      {MARK_CHANNELS.map((c) => (
        <button key={c.k} type="button" className="ol-mark-ch" data-testid={`open-lead-mark-${c.k}`} disabled={marking} onClick={() => void markVia(drafts, c.k)}>{c.label}</button>
      ))}
      <button type="button" className="ol-mark-cancel" data-testid="open-lead-mark-cancel" onClick={() => setMarkChoice(null)}>Cancel</button>
    </div>
  );
  return (
    <Glass testId="open-leads-section">
      <div className="rh-head" style={{ flexWrap: "wrap" }}>
        <h2>Open leads</h2>
        <span className="home-job-tools">
          {rows.length > 0 && (
            <label className="open-lead-selectall" data-testid="open-leads-select-all">
              <Checkbox data-no-min checked={allOn ? true : selected.length > 0 ? "indeterminate" : false} onCheckedChange={(v) => setPicked(v === true ? rows.map((row) => row.id) : [])} aria-label="Select all visible" />
              <span>Select all visible</span>
              {selected.length > 0 && <b data-testid="open-leads-selected-count">{selected.length} selected</b>}
            </label>
          )}
          {stale.length > 0 && (
            <button type="button" className="open-lead-archive" data-testid="archive-old-leads" onClick={() => setConfirm(true)}>
              Archive {stale.length} old lead{stale.length === 1 ? "" : "s"}
            </button>
          )}
          <Link to="/admin/quotes?status=archived" className="home-yard-link" data-testid="open-leads-archived">Archived</Link>
          <span className="rh-count" data-testid="open-leads-count">{rows.length}</span>
        </span>
      </div>
      {selected.length > 0 && (
        <div className="open-lead-bulk" data-testid="open-lead-bulk">
          <b data-testid="open-lead-bulk-count">{selected.length} selected</b>
          <button type="button" className="open-lead-mark" data-testid="bulk-mark-sent" onClick={() => { setChannel("email"); setMarkOpen(true); }}>Mark sent</button>
          {archivable.length > 0 && (
            <button type="button" className="open-lead-archive" data-testid="bulk-archive" onClick={() => { setArchiveReason(""); setArchiveOpen(true); }}>Archive</button>
          )}
          <button type="button" className="open-lead-archive" data-testid="bulk-send" onClick={() => void openReview()}>Send</button>
          <button type="button" className="open-lead-quick" data-testid="bulk-clear" onClick={clearPick}>Clear</button>
        </div>
      )}
      {rows.length === 0 && <p className="rh-muted" data-testid="open-leads-empty">There are no open leads.</p>}
      {groups.map((group) => {
        const open = isOpen(group.key);
        const panelId = `open-lead-client-${group.key.replace(/[^a-z0-9]+/g, "-")}`;
        return (
          <div key={group.key} className={open ? "ol-client is-open" : "ol-client"} data-testid="open-lead-client" data-client={group.customer} data-open={open ? "1" : "0"}>
            <button
              type="button"
              className="ol-client-btn"
              data-testid="open-lead-client-toggle"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => toggleClient(group.key)}
            >
              <span className="ol-client-name">{group.customer}</span>
              <span className="ol-client-count" data-testid="open-lead-client-count" aria-label={`${group.count} open lead${group.count === 1 ? "" : "s"}`}>{group.count}</span>
              <span className="ol-client-meta" data-testid="open-lead-client-meta">
                {[group.totalLabel, group.summary].filter(Boolean).join(" · ")}
                {group.stale > 0 && <span className="ol-client-old"> · {group.stale} old</span>}
              </span>
              <ChevronDown className="ol-client-chev" aria-hidden="true" />
            </button>
            {open && (
              <div id={panelId} className="ol-client-rows" data-testid="open-lead-client-rows">
                {group.drafts.length > 1 && actions?.onBulkMarkSent && (
                  <div className="ol-group-mark">
                    {markChoice === `group:${group.key}` ? channelChoice(`group:${group.key}`, group.drafts) : (
                      <button type="button" className="ol-mark-btn" data-testid="open-lead-group-mark" onClick={() => setMarkChoice(`group:${group.key}`)}>
                        Mark all {group.drafts.length} drafts sent
                      </button>
                    )}
                  </div>
                )}
                {group.rows.map((row) => {
                  const send = canSend(row);
                  const mark = canMarkSent(row);
                  const archive = allow(row);
                  const title = row.kind === "lead" ? (row.place || "New lead") : (row.quoteRef || row.place || row.stage);
                  return (
                    <div key={row.id} className="ol-item" data-testid="open-lead-item">
                      <div className="rh-row open-lead-line ol-line">
                        <label className="open-lead-tick" onClick={stop} onKeyDown={stop}>
                          <Checkbox data-no-min data-testid="open-lead-tick" checked={picked.includes(row.id)} onCheckedChange={() => toggle(row.id)} aria-label={`Select ${row.customer}${row.quoteRef ? ` ${row.quoteRef}` : ""}`} />
                        </label>
                        <Link to={row.href} className="open-lead-main" data-testid="open-lead-row">
                          <HomeRowPeek detail={row.detail} forceOpen={actions?.forcePeekId === row.id}>
                            <b className="ol-item-title">{title}</b>
                            {row.place && row.kind !== "lead" && title !== row.place && <div className="rh-sub" data-testid="open-lead-place">{row.place}</div>}
                          </HomeRowPeek>
                          <div className="rh-muted">{row.stage}{row.typeLabel ? ` · ${row.typeLabel}` : ""}{row.amountLabel ? ` · ${row.amountLabel}` : ""}</div>
                          <div className="ol-marks" data-testid="open-lead-marks">
                            {openLeadMarks(row).map((mark) => (
                              <span key={`${mark.label}-${mark.ago || ""}`} className={`ol-mark ol-mark-${mark.tone}`} data-testid="open-lead-status">
                                <span className="ol-mark-main">
                                  {mark.tone === "sent" && <span className="ol-mark-tick" aria-hidden="true">✓</span>}
                                  {mark.label}
                                </span>
                                {mark.ago && <span className="ol-mark-ago" data-testid="open-lead-sent-ago">{mark.ago}</span>}
                                {mark.detail && <span className="ol-mark-detail" data-testid="open-lead-sent-date">{mark.detail}</span>}
                              </span>
                            ))}
                          </div>
                          {row.stale && <div className="rh-old" data-testid="open-lead-old">Old — archive?</div>}
                        </Link>
                        <div className="open-lead-tools ol-tools" onClick={stop} onKeyDown={stop}>
                          <DropdownMenu modal={false} open={actions?.forceMenuId === row.id ? true : undefined}>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${row.customer}${row.quoteRef ? ` ${row.quoteRef}` : ""}`} data-testid="open-lead-menu">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" data-testid="open-lead-menu-list">
                              {send && <DropdownMenuItem data-testid="open-lead-menu-send" onSelect={() => actions?.onSend?.(row)}>Send</DropdownMenuItem>}
                              {mark && <DropdownMenuItem data-testid="open-lead-menu-mark-sent" onSelect={() => setMarkChoice(row.id)}>Mark as sent</DropdownMenuItem>}
                              <DropdownMenuItem data-testid="open-lead-menu-next" onSelect={() => setNextRows([row])}>Next step</DropdownMenuItem>
                              {archive && <DropdownMenuItem data-testid="open-lead-menu-archive" onSelect={() => actions?.onArchive?.(row)}>Archive</DropdownMenuItem>}
                              {(send || mark || archive) && <DropdownMenuSeparator />}
                              <DropdownMenuItem data-testid="open-lead-menu-open" onSelect={() => navigate(row.href)}>Open</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                      <div className="ol-row-actions" onClick={stop} onKeyDown={stop}>
                        {mark && markChoice !== row.id && (
                          <button type="button" className="ol-mark-btn" data-testid="open-lead-mark-sent" onClick={() => setMarkChoice(row.id)}>Mark as sent</button>
                        )}
                        <button type="button" className="ol-next-row" data-testid="open-lead-next" onClick={() => setNextRows([row])}>Next step</button>
                      </div>
                      {mark && markChoice === row.id && channelChoice(row.id, [row])}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      <BulkMarkSentDialog
        open={markOpen}
        onOpenChange={setMarkOpen}
        markCount={sentSplit.mark.length}
        already={sentSplit.already}
        other={sentSplit.other}
        channel={channel}
        onChannel={setChannel}
        busy={busy}
        onConfirm={() => void runMark()}
      />
      <OpenLeadNextStep
        open={!!nextRows?.length}
        rows={nextRows || []}
        canArchive={!!nextRows?.length && nextRows.every(allow)}
        busy={planning}
        onClose={() => setNextRows(null)}
        onChoose={(choice) => void savePlan(choice)}
      />
      <Dialog open={archiveOpen} onOpenChange={(next) => { if (!busy) setArchiveOpen(next); }}>
        <DialogContent className="sm:max-w-md" data-testid="bulk-archive-dialog">
          <DialogHeader>
            <DialogTitle>Archive {archivable.length} selected?</DialogTitle>
            <DialogDescription>One reason covers every ticked lead you are allowed to archive. The rest stay. Nothing is deleted or emailed. Undo puts them all back.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1 text-sm">
            <Label htmlFor="bulk-archive-reason">Reason</Label>
            <Textarea id="bulk-archive-reason" rows={2} value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} placeholder="e.g. No reply" />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setArchiveOpen(false)}>Cancel</Button>
            <Button className="bg-[#C2410C] text-white hover:bg-[#9a3412]" disabled={!reasonOk(archiveReason) || busy} data-testid="bulk-archive-confirm" onClick={() => void runArchive()}>Archive</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!review} onOpenChange={(next) => { if (!next && !busy) { setReview(null); setResults(null); } }}>
        <DialogContent className="sm:max-w-lg" data-testid="bulk-send-review">
          <DialogHeader>
            <DialogTitle>Send these quotes?</DialogTitle>
            <DialogDescription>Nothing is emailed until you confirm. Each quote uses the same send as a single quote. Rows without an email are skipped.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-64 space-y-2 overflow-auto text-sm">
            {(review || []).map((line) => (
              <li key={line.id} data-testid="bulk-send-line" className="rounded-md border px-2 py-1.5">
                <b>{line.customer}</b>
                <div className="text-muted-foreground">{[line.quoteRef, line.amountLabel].filter(Boolean).join(" · ") || "No quote"}</div>
                <div>{line.email || "No email"}{line.phone ? ` · ${line.phone}` : " · No phone"}</div>
                {line.block && <div className="font-semibold text-[#9a3412]" data-testid="bulk-send-block">{line.block}</div>}
              </li>
            ))}
          </ul>
          {results && (
            <ul className="space-y-1 text-sm" data-testid="bulk-send-results">
              {results.map((item) => <li key={item.customer}>{item.ok ? "Sent" : "Not sent"} · {item.customer} · {item.detail}</li>)}
            </ul>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => { setReview(null); setResults(null); }}>Close</Button>
            <Button className="bg-[#C2410C] text-white hover:bg-[#9a3412]" disabled={busy || sendableLines(review || []).length === 0 || !!results} data-testid="bulk-send-confirm" onClick={() => void runSend()}>Send {sendableLines(review || []).length}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="sm:max-w-md" data-testid="archive-old-confirm">
          <DialogHeader>
            <DialogTitle>Archive {stale.length} old lead{stale.length === 1 ? "" : "s"}?</DialogTitle>
            <DialogDescription>
              These have had no activity for more than {warnDays} days. They leave this list. Nothing is deleted, and no email or WhatsApp is sent. You can restore a quote from Archived on the quotes list.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button className="bg-[#C2410C] text-white hover:bg-[#9a3412]" data-testid="archive-old-confirm-yes" onClick={archiveStale}>
              Archive {stale.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Glass>
  );
}
