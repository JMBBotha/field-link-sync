/**
 * Mandy overlay chrome. The live dock and the screenshot harness share this
 * so Home, chat cards, confirm and toast are the real states.
 */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type UIEvent } from "react";
import { Check, Loader2, MessageSquarePlus, Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import type { MandyChoice, MandyResult } from "@/lib/mandy/actions";
import { isMandyBusy, mandyStatusLabel, type MandyPhase } from "@/lib/mandy/realtimeTurn";
import { MANDY_CHIPS, type MandyCard, type MandyChatTurn, type MandyNudge, type MandyPending, type MandyShare, type MandyToday } from "@/lib/mandy/assistantUi";
import type { MandyHomeStat } from "@/lib/mandy/homeActions";
import { liveInputValue, mandyOverlayStatus, mandyStopActive } from "@/lib/mandy/overlayStatus";
import { chatDistanceFromBottom, nextChatStick, orbParallax } from "@/lib/mandy/chatScroll";
import { clientShareUrl, copyShareText, emailFromCard, whatsappHref } from "@/lib/mandy/shareCards";
import { shareQuoteOrInvoicePdf } from "@/lib/mandy/chatDocument";
import { MandyDial } from "@/components/mandy/MandyDial";
import "./mandyOverlay.css";

type ConfirmCard = NonNullable<MandyResult["confirm"]>;

export function MandyFab({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="mandy-fab print:hidden" onClick={onOpen} aria-label="Ask Mandy" data-testid="mandy-fab">
      <span className="mandy-fab-orb" aria-hidden>
        <span className="mandy-fab-orb-shine" />
      </span>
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
  onTyped, onClose, onNewChat, onToggleMute, onMic, onSend, onChoice, onConfirm, onCancelConfirm, onStop, onReconnect,
  onChip, onNudge, onDismissNudge, onTodayStat, onPendingConfirm, onPendingCancel, onOpenCard,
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
  const stopActive = mandyStopActive(phase, { heard, live });
  const hearingLive = (listening || phase === "hearing") && Boolean(heard.trim());

  useEffect(() => {
    if (!choices.length && !confirm && !pending) return;
    actionRef.current?.scrollIntoView({ block: "nearest" });
  }, [choices, confirm, pending]);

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
          <MandyDial phase={phase} level={level} micMuted={micMuted} live={live} />
        </div>
        {mode === "quote" && <p className="mandy-quote-mode">Quote mode</p>}

        {showHome && (
          <div className="space-y-3" data-testid="mandy-home">
            <h2 className="mandy-home-title">
              Your day, handled by your <span className="italic font-medium">own AI agent.</span>
            </h2>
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
                <p className={turn.role === "user" ? "mandy-bubble-user" : "mandy-bubble-assistant"}>
                  {turn.text}
                </p>
                {turn.cards?.length ? <CardList cards={turn.cards} onOpen={onOpenCard} /> : null}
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
            {cards?.length ? <CardList cards={cards} onOpen={onOpenCard} /> : null}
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
        {stopActive && (
          <button type="button" className="mandy-stop-btn shrink-0" onClick={onStop} data-testid="mandy-stop">Stop</button>
        )}
        {!stopActive && <button type="button" className="sr-only" onClick={onStop} data-testid="mandy-stop">Stop</button>}
        <form className="flex flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSend(); }}>
          <div className={`mandy-input-well ${listening ? "is-listening" : ""} ${micMuted ? "is-muted" : ""}`}>
            <input
              value={inputValue}
              onChange={(e) => onTyped(e.target.value)}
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
          <button type="submit" className="mandy-send-btn" disabled={!typed.trim() && !heard.trim()} aria-label="Send">
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
      <span className="sr-only">{level}</span>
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

function CardList({ cards, onOpen }: { cards: MandyCard[]; onOpen?: (card: MandyCard) => void }) {
  return (
    <div className="space-y-2" data-testid="mandy-cards">
      {cards.map((card, i) => (
        card.share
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
