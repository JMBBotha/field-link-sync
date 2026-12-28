/**
 * Mandy overlay chrome. The live dock and the screenshot harness share this
 * so Home, chat cards, confirm and toast are the real states.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MandyChoice, MandyResult } from "@/lib/mandy/actions";
import { isMandyBusy, mandyStatusLabel, type MandyPhase } from "@/lib/mandy/realtimeTurn";
import { MANDY_CHIPS, type MandyCard, type MandyChatTurn, type MandyNudge, type MandyPending, type MandyShare, type MandyToday } from "@/lib/mandy/assistantUi";
import { clientShareUrl, copyShareText, emailFromCard, whatsappHref } from "@/lib/mandy/shareCards";
import "./mandyOverlay.css";

type ConfirmCard = NonNullable<MandyResult["confirm"]>;

export function MandyFab({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="mandy-fab print:hidden" onClick={onOpen} aria-label="Ask Mandy" data-testid="mandy-fab">
      <span className="sr-only">Ask Mandy</span>
    </button>
  );
}

export function MandyDockView({
  botName, mode, phase, level, heard, reply, choices, confirm, typed, muted, live, embedded, step,
  today, nudge, turns, cards, pending, toast, statusLine, home,
  onTyped, onClose, onToggleMute, onMic, onSend, onChoice, onConfirm, onCancelConfirm, onStop, onReconnect,
  onChip, onNudge, onDismissNudge, onPendingConfirm, onPendingCancel, onOpenCard,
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
  onPendingConfirm?: () => void;
  onPendingCancel?: () => void;
  onOpenCard?: (card: MandyCard) => void;
}) {
  const label = mandyStatusLabel(phase);
  const listening = phase === "listening";
  const speaking = phase === "speaking" || phase === "greeting";
  const thinking = phase === "thinking" || phase === "working" || phase === "hearing";
  const micDisabled = !live && isMandyBusy(phase);
  const actionRef = useRef<HTMLDivElement>(null);
  const showHome = home !== false && !(turns && turns.length) && !heard && !reply && !choices.length && !confirm && !pending;

  useEffect(() => {
    if (!choices.length && !confirm && !pending) return;
    actionRef.current?.scrollIntoView({ block: "nearest" });
  }, [choices, confirm, pending]);

  const sheet = (
    <div
      className={embedded ? "mandy-sheet mandy-sheet-embedded" : "mandy-sheet"}
      data-testid="mandy-dock"
      data-phase={phase}
    >
      {toast && <div className="mandy-toast" data-testid="mandy-toast">{toast}</div>}
      <div className="flex items-center justify-between px-4 pb-1 pt-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/80">{botName || "Mandy"}</p>
          <p className="text-sm font-medium text-white" data-testid="mandy-status">{statusLine || label}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8 text-white hover:bg-white/15" onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"}>
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-white hover:bg-white/15" onClick={onClose} aria-label="Close Mandy">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-8">
        <div className="mandy-orb" data-busy={thinking || listening ? "true" : "false"} aria-hidden />
        {mode === "quote" && <p className="text-center text-xs font-semibold text-white">Quote mode</p>}

        {showHome && (
          <div className="space-y-3" data-testid="mandy-home">
            <h2 className="px-1 text-[22px] font-semibold leading-tight text-white sm:text-[28px]">
              Your day, handled by your <span className="italic font-medium">own AI agent.</span>
            </h2>
            <div className="mandy-glass p-3" data-testid="mandy-today">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#157098] dark:text-[#7fd4f5]">Today</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <TodayStat label="Pending leads" value={today?.pending_leads} />
                <TodayStat label="Jobs today" value={today?.jobs_today} />
                <TodayStat label="Overdue follow-ups" value={today?.overdue_followups} />
                <TodayStat label="Paid to review" value={today?.paid_awaiting_review} />
              </div>
              <p className="mt-2 text-xs text-[#3d4f63] dark:text-[#b7c9d8]">
                {today ? `${today.open_holes} open housekeeping items` : "Loading live company figures…"}
              </p>
            </div>
            {nudge && (
              <div className="mandy-glass p-3" data-testid="mandy-nudge">
                <p className="text-sm font-semibold">{nudge.title}</p>
                <p className="mt-1 text-sm text-[#3d4f63] dark:text-[#b7c9d8]">{nudge.body}</p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" className="h-10 flex-1 bg-[#29A9E1] text-white hover:bg-[#1d93c7]" onClick={onNudge} data-testid="mandy-nudge-review">
                    {nudge.action || "Review"}
                  </Button>
                  <Button type="button" variant="outline" className="h-10" onClick={onDismissNudge} data-testid="mandy-nudge-later">
                    Not now
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2" data-testid="mandy-chips">
              {MANDY_CHIPS.map((chip) => (
                <button key={chip.id} type="button" className="mandy-chip" onClick={() => onChip?.(chip.prompt)}>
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
                <p className={turn.role === "user"
                  ? "max-w-[85%] rounded-2xl bg-[#122033] px-3 py-2 text-sm text-white"
                  : "max-w-[92%] text-sm text-[#0f2740] dark:text-[#e8f4fb]"}
                >
                  {turn.text}
                </p>
                {turn.cards?.length ? <CardList cards={turn.cards} onOpen={onOpenCard} /> : null}
              </div>
            ))}
            {heard && !(turns && turns.length) && <p className="text-sm text-white/80">You: “{heard}”</p>}
            {reply && !(turns && turns.length) && <p className="text-sm text-[#0f2740] dark:text-[#e8f4fb]" data-testid="mandy-reply">{reply}</p>}
            {(thinking || statusLine) && (
              <div className="mandy-glass inline-flex items-center gap-2 px-3 py-2 text-sm" data-testid="mandy-step">
                <Loader2 className="h-4 w-4 animate-spin text-[#157098]" />
                {statusLine || step || "Checking Field Lynk…"}
              </div>
            )}
            {cards?.length ? <CardList cards={cards} onOpen={onOpenCard} /> : null}
          </div>
        )}

        {(choices.length > 0 || confirm) && (
          <div ref={actionRef} className="space-y-2" data-testid="mandy-action-bar">
            {choices.map((c, i) => (
              <Button
                key={`${c.action}-${c.label}-${i}`}
                type="button"
                data-testid={i === 0 ? "mandy-choice-primary" : undefined}
                className="h-11 w-full bg-[#C2410C] text-white"
                onClick={() => onChoice(c)}
              >
                {c.label}
              </Button>
            ))}
            {confirm && (
              <div className="mandy-glass p-3" data-testid={confirm.danger ? "mandy-danger-card" : "mandy-confirm-card"}>
                <p className="text-sm font-semibold">{confirm.summary}</p>
                <div className="mt-2 flex gap-2">
                  <Button type="button" data-testid="mandy-confirm" className="h-11 flex-1 bg-[#C2410C] text-white" onClick={onConfirm}>
                    <Check className="mr-1 h-4 w-4" /> Confirm
                  </Button>
                  <Button type="button" variant="outline" className="h-11" onClick={onCancelConfirm}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        )}

        {phase === "disconnected" && (
          <div className="mandy-glass p-3" data-testid="mandy-disconnected">
            <p className="text-sm font-semibold">Mandy disconnected, tap to reconnect</p>
            <Button type="button" className="mt-2 h-11 w-full bg-[#C2410C] text-white" onClick={onReconnect}>Reconnect</Button>
          </div>
        )}
      </div>

      {(pending) && (
        <div className="mandy-confirm-sheet" data-testid="mandy-pending-sheet">
          <div className="mandy-confirm-card">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#16a34a] text-white">
              <Check className="h-6 w-6" />
            </div>
            <p className="text-center text-lg font-semibold">Confirm this change</p>
            <p className="mt-1 text-center text-sm text-[#3d4f63] dark:text-[#b7c9d8]">{pending.summary}</p>
            <div className="mt-4 flex gap-2">
              <Button type="button" className="h-11 flex-1 rounded-full bg-[#29A9E1] text-white" onClick={onPendingConfirm} data-testid="mandy-pending-confirm">
                Confirm
              </Button>
              <Button type="button" variant="outline" className="h-11 rounded-full" onClick={onPendingCancel}>Cancel</Button>
            </div>
          </div>
        </div>
      )}

      <div className="mandy-inputbar">
        {(thinking || speaking || listening) && (
          <button type="button" className="shrink-0 text-xs font-semibold text-white/80" onClick={onStop} data-testid="mandy-stop">Stop</button>
        )}
        {!(thinking || speaking || listening) && <button type="button" className="sr-only" onClick={onStop} data-testid="mandy-stop">Stop</button>}
        <form className="flex flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSend(); }}>
          <input
            value={typed}
            onChange={(e) => onTyped(e.target.value)}
            placeholder="What should I take care of?"
            disabled={phase === "working" || phase === "thinking"}
            data-testid="mandy-input"
          />
          <button type="button" className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white" onClick={onMic} disabled={micDisabled} aria-label={listening ? "Stop listening" : "Microphone"}>
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button type="submit" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#29A9E1] text-white" disabled={!typed.trim()} aria-label="Send">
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

function TodayStat({ label, value }: { label: string; value?: number }) {
  return (
    <div>
      <p className="text-lg font-semibold">{value ?? "—"}</p>
      <p className="text-[11px] text-[#3d4f63] dark:text-[#b7c9d8]">{label}</p>
    </div>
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
        {card.subtitle && <p className="text-xs text-[#3d4f63] dark:text-[#b7c9d8]">{card.subtitle}</p>}
        {card.meta && card.kind !== "draft" && <p className="mt-1 text-xs text-[#3d4f63] dark:text-[#b7c9d8]">{card.meta}</p>}
      </div>
      <div className="text-right">
        {card.amount && <p className="text-sm font-semibold">{card.amount}</p>}
        {card.status && <p className="text-[11px] uppercase tracking-wide text-[#157098]">{card.status}</p>}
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

  return (
    <div className="mandy-glass w-full p-3 text-left" data-testid={`mandy-share-${share.kind}`}>
      <CardHead card={card} />
      {draft && (
        <div className="mt-2 space-y-2">
          <input className="w-full rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-sm dark:bg-black/20" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Draft subject" />
          <textarea className="min-h-20 w-full rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-sm dark:bg-black/20" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Draft message" />
        </div>
      )}
      {(share.emailSetupHint || share.whatsappSetupHint) && (
        <p className="mt-2 text-[11px] text-[#9a3412] dark:text-[#fdba74]" data-testid="mandy-share-setup">
          {[share.emailSetupHint, share.whatsappSetupHint].filter(Boolean).join(" ")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!draft && (
          <button type="button" className="mandy-chip" data-testid="mandy-share-open" onClick={() => onOpen?.({ ...card, href: share.previewHref || card.href })}>
            Open / Preview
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
