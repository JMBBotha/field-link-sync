/**
 * Mandy overlay chrome. The live dock and the screenshot harness share this
 * so Home, chat cards, confirm and toast are the real states.
 */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type UIEvent } from "react";
import { Camera, Check, FolderOpen, ImagePlus, Loader2, MessageSquarePlus, Mic, MicOff, Paperclip, Send, Volume2, VolumeX, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { MandyChoice, MandyResult } from "@/lib/mandy/actions";
import { isMandyBusy, mandyStatusLabel, type MandyPhase } from "@/lib/mandy/realtimeTurn";
import { MANDY_CHIPS, type MandyCard, type MandyChatTurn, type MandyNudge, type MandyPending, type MandyShare, type MandyToday } from "@/lib/mandy/assistantUi";
import type { MandyHomeStat } from "@/lib/mandy/homeActions";
import { liveInputValue, mandyOverlayStatus, mandyStopActive } from "@/lib/mandy/overlayStatus";
import { chatDistanceFromBottom, nextChatStick, orbParallax } from "@/lib/mandy/chatScroll";
import { clientShareUrl, copyShareText, emailFromCard, whatsappHref } from "@/lib/mandy/shareCards";
import { shareQuoteOrInvoicePdf } from "@/lib/mandy/chatDocument";
import { MandyDial } from "@/components/mandy/MandyDial";
import { MandyCloudOrb } from "@/components/mandy/MandyCloudOrb";
import type { PendingAttachment } from "@/lib/mandy/attachments";
import { signedMandyUrl } from "@/lib/mandy/attachments";
import "./mandyOverlay.css";

type ConfirmCard = NonNullable<MandyResult["confirm"]>;

export function MandyFab({ onOpen, badge }: { onOpen: () => void; badge?: boolean }) {
  return (
    <button type="button" className="mandy-fab is-cloud print:hidden" onClick={onOpen} aria-label={badge ? "Ask Mandy, design ready" : "Ask Mandy"} data-testid="mandy-fab">
      <span className="mandy-fab-orb" aria-hidden>
        <MandyCloudOrb mood="ready" level={0} mini />
      </span>
      {badge ? <span className="mandy-fab-badge" data-testid="mandy-fab-badge" /> : null}
      <span className="sr-only">Ask Mandy</span>
    </button>
  );
}

function SweepButton({
  children, className = "", swept, onClick, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { swept?: boolean; children: ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`mandy-primary ${done || swept ? "is-swept" : ""} ${className}`.trim()}
      data-swept={done || swept ? "true" : "false"}
      {...rest}
      onClick={(event) => {
        setDone(true);
        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}

export function MandyDockView({
  botName, mode, phase, level, heard, reply, choices, confirm, typed, muted, micMuted = false, live, embedded, step,
  today, nudge, turns, cards, pending, toast, statusLine, home,
  attachments, attachError, uploading,
  onTyped, onClose, onNewChat, onToggleMute, onMic, onSend, onChoice, onConfirm, onCancelConfirm, onStop, onReconnect,
  onChip, onNudge, onDismissNudge, onTodayStat, onPendingConfirm, onPendingCancel, onOpenCard,
  onAttachFiles, onRemoveAttachment, onAttachDrawing,
  waitForFinish = false, onToggleWaitForFinish,
}: {
  botName: string;
  mode: "default" | "quote";
  phase: MandyPhase;
  level: number;
  heard: string;
  reply: string;
  choices: MandyChoice[];
  confirm: ConfirmCard | null;
  typed: string;
  muted: boolean;
  micMuted?: boolean;
  live: boolean;
  embedded?: boolean;
  step?: string | null;
  today?: MandyToday | null;
  nudge?: MandyNudge | null;
  turns?: MandyChatTurn[];
  cards?: MandyCard[];
  pending?: MandyPending | null;
  toast?: string | null;
  statusLine?: string | null;
  home?: boolean;
  attachments?: PendingAttachment[];
  attachError?: string | null;
  uploading?: boolean;
  onTyped: (v: string) => void;
  onClose: () => void;
  onNewChat?: () => void;
  onToggleMute: () => void;
  onMic: () => void;
  onSend: () => void;
  onChoice: (c: MandyChoice) => void;
  onConfirm: () => void;
  onCancelConfirm: () => void;
  onStop: () => void;
  onReconnect: () => void;
  onChip?: (prompt: string) => void;
  onNudge?: () => void;
  onDismissNudge?: () => void;
  onTodayStat?: (stat: MandyHomeStat) => void;
  onPendingConfirm?: () => void;
  onPendingCancel?: () => void;
  onOpenCard?: (card: MandyCard) => void;
  onAttachFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
  onAttachDrawing?: (card: MandyCard) => void;
  waitForFinish?: boolean;
  onToggleWaitForFinish?: (on: boolean) => void;
}) {
  const label = mandyStatusLabel(phase);
  const listening = phase === "listening" && live && !micMuted;
  const speaking = phase === "speaking" || phase === "greeting";
  const thinking = phase === "thinking" || phase === "working" || phase === "hearing" || phase === "starting";
  const micDisabled = !live && isMandyBusy(phase);
  const actionRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const turnCountRef = useRef(turns?.length || 0);
  const heardWasEmpty = useRef(!heard.trim());
  const lastUser = [...(turns || [])].reverse().find((turn) => turn.role === "user");
  const lastAssistant = [...(turns || [])].reverse().find((turn) => turn.role === "assistant");
  const liveHeard = heard.trim() && lastUser?.text !== heard.trim() ? heard.trim() : "";
  const liveReply = reply.trim() && lastAssistant?.text !== reply.trim() ? reply.trim() : "";
  const showHome = home !== false && !(turns && turns.length) && !heard && !reply && !choices.length && !confirm && !pending && !thinking;
  const completed = !showHome && phase === "idle" && Boolean(toast || reply || (turns && turns.some((turn) => turn.role === "assistant")));
  const pill = mandyOverlayStatus(phase, { toast, completed, micMuted, live });
  const inputValue = liveInputValue(typed, heard, listening || phase === "hearing");
  const inputPlaceholder = micMuted ? "Mic muted — tap the mic to talk" : listening ? "Listening…" : "Ask anything";
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emptySendHint, setEmptySendHint] = useState(false);
  const mandyInputRef = useRef<HTMLInputElement | null>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const takeFiles = (list: FileList | File[] | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length) onAttachFiles?.(files);
  };
  const stopActive = mandyStopActive(phase, { heard, live });
  const hearingLive = (listening || phase === "hearing") && Boolean(heard.trim());

  useEffect(() => {
    if (!choices.length && !confirm && !pending) return;
    actionRef.current?.scrollIntoView({ block: "nearest" });
  }, [choices, confirm, pending]);

  useEffect(() => {
    if (!attachOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setAttachOpen(false); };
    const onPointer = (event: MouseEvent) => {
      if (!attachMenuRef.current?.contains(event.target as Node)) setAttachOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [attachOpen]);

  const applyParallax = (scrollTop: number) => {
    const body = bodyRef.current;
    if (!body) return;
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = orbParallax(scrollTop, reduced || showHome);
    body.style.setProperty("--mandy-orb-scale", String(next.scale));
    body.style.setProperty("--mandy-orb-shift", `${next.shift}px`);
    body.style.setProperty("--mandy-orb-fade", String(next.fade));
  };

  const scrollChatToBottom = (smooth: boolean) => {
    const body = bodyRef.current;
    if (!body || showHome || !stickRef.current) return;
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof body.scrollTo === "function") body.scrollTo({ top: body.scrollHeight, behavior: smooth && !reduced ? "smooth" : "auto" });
    else body.scrollTop = body.scrollHeight;
    applyParallax(body.scrollTop);
  };

  const onBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    const body = event.currentTarget;
    const distance = chatDistanceFromBottom(body);
    stickRef.current = nextChatStick({ stick: stickRef.current, distance, userScroll: true, newTurn: false });
    applyParallax(body.scrollTop);
  };

  useEffect(() => {
    const count = turns?.length || 0;
    const newTurn = count > turnCountRef.current || (Boolean(heard.trim()) && heardWasEmpty.current);
    turnCountRef.current = count;
    heardWasEmpty.current = !heard.trim();
    if (newTurn) stickRef.current = nextChatStick({ stick: stickRef.current, distance: 0, userScroll: false, newTurn: true });
    scrollChatToBottom(true);
    applyParallax(bodyRef.current?.scrollTop || 0);
  }, [turns, heard, reply, cards, choices, confirm, pending, step, statusLine, showHome]);

  const sheet = (
    <div
      className={embedded ? "mandy-sheet mandy-sheet-embedded" : "mandy-sheet"}
      onDragOver={(e) => { e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); takeFiles(e.dataTransfer.files); }}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files || []);
        if (files.length) { e.preventDefault(); takeFiles(files); }
      }}
      data-testid="mandy-dock"
      data-phase={phase}
      data-chat={showHome ? "false" : "true"}
    >
      {toast && <div className="mandy-toast" data-testid="mandy-toast">{toast}</div>}
      <div className="mandy-topbar">
        <p className="mandy-brand">{botName || "Mandy"}</p>
        <div className="mandy-topbar-right">
          <span className="mandy-status-pill" data-testid="mandy-status" data-status={pill} aria-label={statusLine || label}>
            <span className="mandy-status-dot" />
            {pill}
          </span>
          {onNewChat && (
            <button type="button" className="mandy-icon-btn" onClick={onNewChat} aria-label="New chat" data-testid="mandy-new-chat">
              <MessageSquarePlus className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            className={`mandy-icon-btn ${muted ? "is-muted" : "is-on"}`}
            onClick={onToggleMute}
            aria-label={muted ? "Unmute speaker" : "Mute speaker"}
            aria-pressed={muted}
            data-testid="mandy-speaker"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button type="button" className="mandy-icon-btn mandy-close-btn" onClick={onClose} aria-label="Close Mandy" data-testid="mandy-close">
            <X className="h-5 w-5" strokeWidth={2.85} />
          </button>
        </div>
      </div>

      <div className="mandy-body" ref={bodyRef} onScroll={onBodyScroll} data-testid="mandy-body">
        <div className="mandy-dial-stage" data-testid="mandy-dial-stage">
          <MandyDial
            phase={phase}
            level={level}
            micMuted={micMuted}
            live={live}
            designerBusy={[...(turns || []).flatMap((turn) => turn.cards || []), ...(cards || [])].some((card) => card.kind === "design_handoff" && card.designStatus !== "ready" && card.designStatus !== "failed")}
          />
        </div>
        {mode === "quote" && <p className="mandy-quote-mode">Quote mode</p>}

        {showHome && (
          <div className="space-y-3" data-testid="mandy-home">
            <h2 className="mandy-home-title">
              Your day, handled by your <span className="italic font-medium">own AI agent.</span>
            </h2>
            {onToggleWaitForFinish && (
              <label className="mandy-glass flex items-center justify-between gap-3 p-3" data-testid="mandy-wait-for-finish">
                <span>
                  <span className="block text-sm font-medium">Don't interrupt me</span>
                  <span className="mandy-muted block text-xs">Mandy waits until you finish speaking. Off keeps the current barge-in.</span>
                </span>
                <Switch checked={waitForFinish} onCheckedChange={(v) => onToggleWaitForFinish(v === true)} aria-label="Don't interrupt me" />
              </label>
            )}
            <div className="mandy-glass p-3" data-testid="mandy-today">
              <p className="mandy-kicker">Today</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <TodayStat label="Pending leads" value={today?.pending_leads} onClick={() => onTodayStat?.("pending_leads")} />
                <TodayStat label="Jobs today" value={today?.jobs_today} onClick={() => onTodayStat?.("jobs_today")} />
                <TodayStat label="Overdue follow-ups" value={today?.overdue_followups} onClick={() => onTodayStat?.("overdue_followups")} />
                <TodayStat label="Paid to review" value={today?.paid_awaiting_review} onClick={() => onTodayStat?.("paid_awaiting_review")} />
              </div>
              {today ? (
                <button type="button" className="mandy-holes mandy-muted text-xs" onClick={() => onTodayStat?.("open_holes")} data-testid="mandy-open-holes">
                  {today.open_holes} open housekeeping items
                </button>
              ) : (
                <p className="mandy-muted mt-2 text-xs">Loading live company figures…</p>
              )}
            </div>
            {nudge && (
              <div className="mandy-glass p-3" data-testid="mandy-nudge">
                <p className="text-sm font-semibold">{nudge.title}</p>
                <p className="mandy-muted mt-1 text-sm">{nudge.body}</p>
                <div className="mt-3 flex gap-2">
                  <SweepButton className="h-10 flex-1" onClick={onNudge} data-testid="mandy-nudge-review">
                    {nudge.action || "Review"}
                  </SweepButton>
                  <button type="button" className="mandy-secondary h-10" onClick={onDismissNudge} data-testid="mandy-nudge-later">
                    Not now
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2" data-testid="mandy-chips">
              {MANDY_CHIPS.map((chip) => (
                <button key={chip.id} type="button" className="mandy-chip" data-testid={`mandy-chip-${chip.id}`} onClick={() => onChip?.(chip.prompt)}>
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!showHome && (
          <div className="space-y-3" data-testid="mandy-chat">
            {(turns || []).map((turn, i) => (
              <div key={i} className={turn.role === "user" ? "flex justify-end" : "space-y-2"}>
                <div className={turn.role === "user" ? "mandy-bubble-user" : "mandy-bubble-assistant"}>
                  {turn.attachments?.length ? <AttachmentThumbs items={turn.attachments} /> : null}
                  {turn.text}
                </div>
                {turn.cards?.length ? <CardList cards={turn.cards} onOpen={onOpenCard} onZoom={setZoom} onAttachDrawing={onAttachDrawing} /> : null}
              </div>
            ))}
            {liveHeard && <p className="mandy-bubble-user mandy-live-caption" data-testid="mandy-live-heard">{liveHeard}</p>}
            {liveReply && <p className="mandy-bubble-assistant" data-testid="mandy-reply">{liveReply}</p>}
            {(thinking || statusLine) && (
              <div className="mandy-glass inline-flex items-center gap-2 px-3 py-2 text-sm" data-testid="mandy-step">
                <Loader2 className="h-4 w-4 animate-spin text-[#29A9E1]" />
                {statusLine || step || "Thinking…"}
              </div>
            )}
            {cards?.length ? <CardList cards={cards} onOpen={onOpenCard} onZoom={setZoom} onAttachDrawing={onAttachDrawing} /> : null}
          </div>
        )}

        {(choices.length > 0 || confirm) && (
          <div ref={actionRef} className="mandy-action-bar" data-testid="mandy-action-bar">
            {choices.map((c, i) => (
              <SweepButton
                key={`${c.action}-${c.label}-${i}`}
                data-testid={i === 0 ? "mandy-choice-primary" : undefined}
                className="h-11 w-full"
                onClick={() => onChoice(c)}
              >
                {c.label}
              </SweepButton>
            ))}
            {confirm && (
              <div className="mandy-glass p-3" data-testid={confirm.danger ? "mandy-danger-card" : "mandy-confirm-card"}>
                <p className="text-sm font-semibold">{confirm.summary}</p>
                <div className="mt-2 flex gap-2">
                  <SweepButton data-testid="mandy-confirm" className="h-11 flex-1" onClick={onConfirm}>
                    <Check className="mr-1 h-4 w-4" /> Confirm
                  </SweepButton>
                  <button type="button" className="mandy-secondary h-11" onClick={onCancelConfirm}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}

        {phase === "disconnected" && (
          <div className="mandy-glass p-3" data-testid="mandy-disconnected">
            <p className="text-sm font-semibold">Mandy disconnected, tap to reconnect</p>
            <SweepButton className="mt-2 h-11 w-full" onClick={onReconnect}>Reconnect</SweepButton>
          </div>
        )}
      </div>

      {(pending) && (
        <div className="mandy-confirm-sheet" data-testid="mandy-pending-sheet">
          <div className="mandy-confirm-card">
            <div className="mandy-confirm-mark">
              <Check className="h-6 w-6" />
            </div>
            <p className="text-center text-lg font-semibold">Confirm this change</p>
            <p className="mandy-muted mt-1 text-center text-sm">{pending.summary}</p>
            <div className="mt-4 flex gap-2">
              <SweepButton className="h-11 flex-1" onClick={onPendingConfirm} data-testid="mandy-pending-confirm">
                Confirm
              </SweepButton>
              <button type="button" className="mandy-secondary h-11" onClick={onPendingCancel}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div className="mandy-inputbar">
        {hearingLive && (
          <p className="mandy-listen-bar" data-testid="mandy-listen-bar">Hearing: {heard}</p>
        )}
        {attachments?.length ? (
          <div className="mandy-attach-row" data-testid="mandy-attach-row">
            {attachments.map((item) => (
              <span key={item.id} className="mandy-attach-thumb">
                {item.previewUrl ? <img src={item.previewUrl} alt={item.name} /> : <span>{item.kind === "pdf" ? "PDF" : "Photo"}</span>}
                <button type="button" aria-label={`Remove ${item.name}`} data-testid={`mandy-attach-remove-${item.id}`} onClick={() => onRemoveAttachment?.(item.id)}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {attachError ? <p className="mandy-attach-error" data-testid="mandy-attach-error">{attachError}</p> : null}
        {emptySendHint ? <p role="alert" className="mandy-attach-error" data-testid="mandy-empty-hint">Type a message or attach a file to send.</p> : null}
        {uploading ? <p className="mandy-muted text-xs">Adding the file…</p> : null}
        {stopActive && (
          <button type="button" className="mandy-stop-btn shrink-0" onClick={onStop} data-testid="mandy-stop">Stop</button>
        )}
        {!stopActive && <button type="button" className="sr-only" onClick={onStop} data-testid="mandy-stop">Stop</button>}
        <form className="flex flex-1 items-center gap-1" onSubmit={(e) => {
          e.preventDefault();
          const hasContent = Boolean(typed.trim() || heard.trim() || (attachments && attachments.length));
          if (!hasContent) {
            setEmptySendHint(true);
            mandyInputRef.current?.focus();
            return;
          }
          setEmptySendHint(false);
          onSend();
        }}>
          <div ref={attachMenuRef} className="mandy-attach-wrap">
          <button type="button" className="mandy-attach-btn" aria-label="Attach a photo or file" data-testid="mandy-attach" onClick={() => setAttachOpen((v) => !v)}>
            <Paperclip className="h-4 w-4" />
          </button>
          {attachOpen && (
            <div className="mandy-attach-menu" data-testid="mandy-attach-menu">
              <button type="button" onClick={() => cameraRef.current?.click()}><Camera className="h-4 w-4" /> Camera</button>
              <button type="button" onClick={() => libraryRef.current?.click()}><ImagePlus className="h-4 w-4" /> Photos</button>
              <button type="button" onClick={() => filesRef.current?.click()}><FolderOpen className="h-4 w-4" /> Files</button>
            </div>
          )}
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { takeFiles(e.target.files); e.target.value = ""; setAttachOpen(false); }} />
          <input ref={libraryRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden onChange={(e) => { takeFiles(e.target.files); e.target.value = ""; setAttachOpen(false); }} />
          <input ref={filesRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.pdf" multiple hidden onChange={(e) => { takeFiles(e.target.files); e.target.value = ""; setAttachOpen(false); }} />
          <div className={`mandy-input-well ${listening ? "is-listening" : ""} ${micMuted ? "is-muted" : ""}`}>
            <input
              ref={mandyInputRef}
              value={inputValue}
              onChange={(e) => { if (emptySendHint) setEmptySendHint(false); onTyped(e.target.value); }}
              placeholder={inputPlaceholder}
              data-testid="mandy-input"
            />
            <button
              type="button"
              className={`mandy-mic-btn ${listening ? "is-live" : ""} ${micMuted ? "is-off" : ""}`}
              onClick={onMic}
              disabled={micDisabled}
              aria-label={micMuted ? "Unmute microphone" : listening ? "Mute microphone" : "Microphone"}
              aria-pressed={listening}
              data-testid="mandy-mic"
            >
              {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>
          <button type="submit" className="mandy-send-btn" aria-label="Send message">
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
      <span className="sr-only">{level}</span>
      {zoom ? (
        <button type="button" className="mandy-zoom" data-testid="mandy-zoom" onClick={() => setZoom(null)}>
          <img src={zoom} alt="Drawing" />
        </button>
      ) : null}
    </div>
  );

  if (embedded) return sheet;
  return <div className="mandy-overlay print:hidden">{sheet}</div>;
}

function TodayStat({ label, value, onClick }: { label: string; value?: number; onClick?: () => void }) {
  return (
    <button type="button" className="mandy-stat" onClick={onClick} data-testid={`mandy-stat-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <p className="mandy-stat-value">{value ?? "—"}</p>
      <p className="mandy-stat-label">{label}</p>
    </button>
  );
}

function CardList({ cards, onOpen, onZoom, onAttachDrawing }: { cards: MandyCard[]; onOpen?: (card: MandyCard) => void; onZoom?: (url: string) => void; onAttachDrawing?: (card: MandyCard) => void }) {
  return (
    <div className="space-y-2" data-testid="mandy-cards">
      {cards.map((card, i) => (
        card.kind === "design_handoff" || card.kind === "design_drawing"
          ? <DesignCard key={`${card.kind}-${card.id || i}`} card={card} onZoom={onZoom} onAttach={onAttachDrawing} />
          : card.share && card.kind !== "design_drawing"
          ? <ShareCard key={`${card.kind}-${card.id || i}`} card={card} onOpen={onOpen} />
          : (
            <button
              key={`${card.kind}-${card.id || i}`}
              type="button"
              className="mandy-glass w-full p-3 text-left"
              onClick={() => onOpen?.(card)}
            >
              <CardHead card={card} />
            </button>
          )
      ))}
    </div>
  );
}

function AttachmentThumbs({ items }: { items: NonNullable<MandyChatTurn["attachments"]> }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(items.map(async (item) => [item.id, await signedMandyUrl(item.previewPath || item.path)] as const)).then((rows) => {
      if (live) setUrls(Object.fromEntries(rows));
    });
    return () => { live = false; };
  }, [items]);
  return (
    <span className="mandy-attach-row">
      {items.map((item) => urls[item.id] ? <img key={item.id} src={urls[item.id]} alt={item.name} className="mandy-bubble-thumb" /> : <span key={item.id}>{item.name}</span>)}
    </span>
  );
}

function DesignCard({ card, onZoom, onAttach }: { card: MandyCard; onZoom?: (url: string) => void; onAttach?: (card: MandyCard) => void }) {
  const drawing = card.kind === "design_drawing";
  const download = async () => {
    const path = card.pdfPath || card.pngPath;
    if (!path) return;
    const url = await signedMandyUrl(path);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };
  const shareFile = async (kind: "whatsapp" | "email") => {
    const path = card.pdfPath;
    if (!path) return;
    const url = await signedMandyUrl(path);
    const res = url ? await fetch(url) : null;
    const blob = res?.ok ? await res.blob() : null;
    if (blob) {
      const file = new File([blob], `${card.status || "design"}.pdf`, { type: "application/pdf" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: card.title });
        return;
      }
    }
    if (kind === "whatsapp") window.open(whatsappHref(card.share || { kind: "draft", emailReady: false, whatsappReady: false }, card.title), "_blank", "noopener,noreferrer");
    else window.location.href = `mailto:?subject=${encodeURIComponent(card.title)}&body=${encodeURIComponent((card.lines || []).join("\n"))}`;
  };
  return (
    <div className="mandy-glass w-full p-3 text-left mandy-design-card" data-testid={drawing ? "mandy-design-drawing" : "mandy-design-handoff"}>
      <CardHead card={card} />
      {card.previewUrl ? (
        <button type="button" className="mandy-design-preview" onClick={() => onZoom?.(card.previewUrl!)}>
          <img src={card.previewUrl} alt={card.title} />
        </button>
      ) : null}
      {!drawing ? <p className="mandy-design-status" data-testid="mandy-design-status">{card.status || "Received"}</p> : null}
      {drawing ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="mandy-chip" data-testid="mandy-design-pdf" onClick={() => { void download(); }}>Download PDF</button>
          <button type="button" className="mandy-chip" onClick={() => { void shareFile("whatsapp"); }}>WhatsApp</button>
          <button type="button" className="mandy-chip" onClick={() => { void shareFile("email"); }}>Email</button>
          <button type="button" className="mandy-chip" data-testid="mandy-design-attach" onClick={() => onAttach?.(card)}>Attach to quote/job</button>
        </div>
      ) : null}
    </div>
  );
}

function CardHead({ card }: { card: MandyCard }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <p className="text-sm font-semibold">{card.title}</p>
        {card.subtitle && <p className="mandy-muted text-xs">{card.subtitle}</p>}
        {card.date && <p className="mandy-muted text-xs">{card.date}</p>}
        {card.meta && card.kind !== "draft" && <p className="mandy-muted mt-1 text-xs">{card.meta}</p>}
        {card.lines?.length ? (
          <ul className="mandy-card-lines">
            {card.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}
      </div>
      <div className="text-right">
        {card.amount && <p className="text-sm font-semibold">{card.amount}</p>}
        {card.status && <p className="mandy-kicker">{card.status}</p>}
        {card.badge && <p className="text-sm font-semibold">{card.badge}</p>}
      </div>
    </div>
  );
}

function ShareCard({ card, onOpen }: { card: MandyCard; onOpen?: (card: MandyCard) => void }) {
  const share = card.share as MandyShare;
  const [subject, setSubject] = useState(share.subject || card.title);
  const [body, setBody] = useState(share.body || card.meta || "");
  const [note, setNote] = useState<string | null>(null);
  const link = clientShareUrl(share);
  const draft = share.kind === "draft";

  const runEmail = async () => {
    const result = await emailFromCard(share, body, subject);
    setNote(result.message);
    if (result.fallback) window.location.href = result.fallback;
  };
  const runWhatsApp = () => {
    if (!share.whatsappReady) setNote(share.whatsappSetupHint || "WhatsApp settings need setup.");
    window.open(whatsappHref(share, body), "_blank", "noopener,noreferrer");
  };
  const runPdf = async () => {
    setNote("Preparing the PDF…");
    const result = await shareQuoteOrInvoicePdf(card);
    setNote(result.message);
  };

  return (
    <div className="mandy-glass w-full p-3 text-left" data-testid={`mandy-share-${share.kind}`}>
      <CardHead card={card} />
      {draft && (
        <div className="mt-2 space-y-2">
          <input className="mandy-field text-sm" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Draft subject" />
          <textarea className="mandy-field min-h-20 text-sm" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Draft message" />
        </div>
      )}
      {(share.emailSetupHint || share.whatsappSetupHint) && (
        <p className="mt-2 text-[11px] text-[#9a3412] dark:text-[#fdba74]" data-testid="mandy-share-setup">
          {[share.emailSetupHint, share.whatsappSetupHint].filter(Boolean).join(" ")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!draft && (
          <button type="button" className="mandy-chip" data-testid="mandy-share-pdf" onClick={() => { void runPdf(); }}>
            PDF
          </button>
        )}
        {!draft && (
          <button type="button" className="mandy-chip" data-testid="mandy-share-open" onClick={() => onOpen?.({ ...card, href: share.previewHref || card.href })}>
            Open full page
          </button>
        )}
        <button
          type="button"
          className="mandy-chip"
          data-testid="mandy-share-copy"
          onClick={() => { void copyShareText(draft ? `${subject}\n\n${body}` : (link || card.title)).then(() => setNote("Copied.")); }}
        >
          {draft ? "Copy" : share.kind === "quote" ? "Copy client link" : "Copy link"}
        </button>
        <button type="button" className="mandy-chip" data-testid="mandy-share-email" onClick={() => { void runEmail(); }}>
          {draft ? "Send via Email" : "Email"}
        </button>
        <button type="button" className="mandy-chip" data-testid="mandy-share-whatsapp" onClick={runWhatsApp}>
          {draft ? "Send via WhatsApp" : "WhatsApp"}
        </button>
      </div>
      {note && <p className="mt-2 text-xs text-[#157098]">{note}</p>}
    </div>
  );
}
