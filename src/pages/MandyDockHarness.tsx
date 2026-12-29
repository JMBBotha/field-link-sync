/** Screenshot harness for Mandy's overlay states. Dummy copy only — not a live session. */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MandyDockView, MandyFab } from "@/components/mandy/MandyDockView";
import type { MandyChoice, MandyResult } from "@/lib/mandy/actions";
import type { MandyPhase } from "@/lib/mandy/realtimeTurn";
import type { MandyCard, MandyChatTurn, MandyNudge, MandyPending, MandyToday } from "@/lib/mandy/assistantUi";
import { HOME_STAT_PROMPTS, homeStatFallback, reviewNudgeDetails, type MandyHomeStat } from "@/lib/mandy/homeActions";

type Shot = {
  phase: MandyPhase;
  level: number;
  heard: string;
  reply: string;
  step?: string | null;
  choices?: MandyChoice[];
  confirm?: NonNullable<MandyResult["confirm"]> | null;
  home?: boolean;
  today?: MandyToday | null;
  nudge?: MandyNudge | null;
  turns?: MandyChatTurn[];
  cards?: MandyCard[];
  pending?: MandyPending | null;
  toast?: string | null;
  statusLine?: string | null;
};

const TODAY: MandyToday = {
  pending_leads: 3,
  overdue_followups: 1,
  jobs_today: 4,
  paid_awaiting_review: 2,
  open_holes: 5,
};

const NUDGE: MandyNudge = {
  kind: "followup",
  title: "Overdue follow-up",
  body: "Yaseen Patel · Q-2026-0063",
  action: "Review",
  href: "/admin/estimates/demo",
};

const QUOTE_CARDS: MandyCard[] = [
  {
    kind: "quote", id: "q1", title: "Q-2026-0063", subtitle: "Yaseen Patel", amount: "R19 883", status: "sent", href: "/admin/estimates/demo",
    share: { kind: "quote", quoteId: "q1", publicToken: "demo-token", previewHref: "/admin/estimates/demo", email: "yaseen@example.com", phone: "0825550101", recipient: "Yaseen Patel", subject: "Your quote Q-2026-0063", body: "Hi Yaseen, your quote is ready.", emailReady: false, whatsappReady: false, emailSetupHint: "Email settings need setup.", whatsappSetupHint: "WhatsApp settings need setup." },
  },
  {
    kind: "invoice", id: "i1", title: "INV-045", subtitle: "Yaseen Patel", amount: "R9 800", status: "sent", href: "/admin/invoices/demo",
    share: { kind: "invoice", invoiceId: "i1", previewHref: "/admin/invoices/demo", email: "yaseen@example.com", phone: "0825550101", recipient: "Yaseen Patel", subject: "Invoice INV-045", body: "Hi Yaseen, invoice INV-045 is ready.", emailReady: true, whatsappReady: true },
  },
];

const SHOTS: Record<string, Shot> = {
  home: { phase: "idle", level: 0, heard: "", reply: "", home: true, today: TODAY, nudge: NUDGE },
  listening: { phase: "listening", level: 0.72, heard: "open the last quote", reply: "", home: true, today: TODAY, nudge: NUDGE },
  hearing: { phase: "hearing", level: 0, heard: "", reply: "" },
  thinking: {
    phase: "thinking",
    level: 0,
    heard: "Find Yaseen's quotes",
    reply: "",
    home: false,
    statusLine: "Checking Massair CT quotes and invoices…",
    turns: [{ role: "user", text: "Find Yaseen's quotes" }],
  },
  search: {
    phase: "thinking",
    level: 0,
    heard: "Find Yaseen's quotes",
    reply: "",
    home: false,
    statusLine: "Checking Massair CT quotes and invoices…",
    turns: [{ role: "user", text: "Find Yaseen's quotes" }],
  },
  speaking: { phase: "speaking", level: 0.62, heard: "", reply: "Opened Q-2026-0056 for Smith.", home: false, turns: [{ role: "user", text: "Open the last quote" }, { role: "assistant", text: "Opened Q-2026-0056 for Smith." }] },
  chat: {
    phase: "listening",
    level: 0.4,
    heard: "",
    reply: "Here is Q-2026-0079 for Built Construction Solutions (Pty) Ltd.",
    home: false,
    turns: [
      { role: "assistant", text: "Hi Johan, what can I do for you?" },
      { role: "user", text: "Can you open the last quote for me please?" },
      {
        role: "assistant",
        text: "Here is Q-2026-0079 for Built Construction Solutions (Pty) Ltd.",
        cards: [{
          kind: "quote",
          id: "q-0079",
          title: "Q-2026-0079",
          subtitle: "Built Construction Solutions (Pty) Ltd",
          amount: "R19 883",
          status: "sent",
          date: "12 Dec 2026",
          href: "/admin/estimates/demo",
          lines: ["1 × Samsung 24K", "1 × 3 m piping kit", "3.5 h labour"],
          share: { kind: "quote", quoteId: "q-0079", publicToken: "demo-token", previewHref: "/admin/estimates/demo", email: "office@built.example", phone: "0825550101", recipient: "Built Construction Solutions (Pty) Ltd", subject: "Your quote Q-2026-0079", body: "Hi, your quote Q-2026-0079 is ready.", emailReady: false, whatsappReady: false },
        }],
      },
    ],
  },
  cards: {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Here are the quote and invoice cards. Nothing is sent until you tap.",
    home: false,
    turns: [
      { role: "user", text: "Find Yaseen's quotes" },
      { role: "assistant", text: "Here are the quote and invoice cards. Nothing is sent until you tap.", cards: QUOTE_CARDS },
    ],
  },
  draft: {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Draft ready. Review it, then tap Copy, Email or WhatsApp.",
    home: false,
    turns: [{
      role: "assistant",
      text: "Draft ready. Nothing has been sent.",
      cards: [{
        kind: "draft",
        title: "Follow-up for Yaseen",
        subtitle: "Yaseen Patel",
        share: { kind: "draft", email: "yaseen@example.com", phone: "0825550101", recipient: "Yaseen Patel", subject: "Your quote Q-2026-0063", body: "Hi Yaseen, just checking you received the quote.", emailReady: false, whatsappReady: false, emailSetupHint: "Email settings need setup.", whatsappSetupHint: "WhatsApp settings need setup." },
      }],
    }],
  },
  confirm: {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Archive this quote? Reason: Client went elsewhere",
    home: false,
    turns: [{ role: "user", text: "Archive Yaseen's quote" }, { role: "assistant", text: "Archive this quote? Reason: Client went elsewhere" }],
    pending: { token: "demo", tool: "archive_quote", summary: "Archive this quote? Reason: Client went elsewhere", args: {} },
  },
  toast: {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Quote archived.",
    home: false,
    toast: "Quote archived",
    turns: [{ role: "assistant", text: "Quote archived." }],
  },
  done: {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Quote archived.",
    home: false,
    toast: "Quote archived",
    turns: [{ role: "assistant", text: "Quote archived." }],
  },
  choices: {
    phase: "speaking",
    level: 0,
    heard: "Why is the new lead Quibus de Jager waiting",
    reply: "The closest lead is Cobus de Jager. Tap the buttons in my chat panel, or say yes.",
    home: false,
    choices: [
      { label: "Cobus de Jager", action: "why_lead_waiting", args: { lead: "Cobus de Jager" } },
      { label: "Add new client", action: "add_new_client", args: {} },
    ],
  },
  disconnected: {
    phase: "disconnected",
    level: 0,
    heard: "Pass that on",
    reply: "I've logged that as a feedback request for the platform owner to review.",
    home: false,
  },
  "chat-scroll": {
    phase: "listening",
    level: 0.3,
    heard: "",
    reply: "Here is 0010016 for CAPE ESTATES PAARL.",
    home: false,
    turns: [
      { role: "assistant", text: "Hi Johan, what can I do for you?" },
      { role: "user", text: "Can you open the invoice for house 18 please, if we have one?" },
      { role: "assistant", text: "Here is 0010016 · CAPE ESTATES PAARL · House 18." },
      { role: "user", text: "What is still owing on that house?" },
      { role: "assistant", text: "House 18 still has the draft invoice open. Nothing has been sent." },
      { role: "user", text: "Show me the last quote for Cape Estates." },
      { role: "assistant", text: "The last Cape Estates quote is Q-2026-0018 for House 18." },
      { role: "user", text: "And the job for that house?" },
      { role: "assistant", text: "House 18 has an installation job booked. I can open it if you want." },
      { role: "user", text: "Open the invoice again." },
      {
        role: "assistant",
        text: "Here is 0010016 for CAPE ESTATES PAARL.",
        cards: [{
          kind: "invoice",
          id: "inv-0010016",
          title: "0010016",
          subtitle: "CAPE ESTATES PAARL · House 18",
          amount: "R18 800",
          status: "draft",
          date: "2 Nov 2026",
          href: "/admin/invoices/demo",
          lines: ["1 × HOUSE 18 - CAPE ESTATES PAARL"],
          share: { kind: "invoice", invoiceId: "inv-0010016", previewHref: "/admin/invoices/demo", email: "office@cape.example", phone: "0825550101", recipient: "CAPE ESTATES PAARL", subject: "Invoice 0010016", body: "Hi, invoice 0010016 is ready.", emailReady: true, whatsappReady: true },
        }],
      },
    ],
  },
  "chat-idle": {
    phase: "idle",
    level: 0,
    heard: "",
    reply: "Here is 0010016 for CAPE ESTATES PAARL.",
    home: false,
    turns: [
      { role: "assistant", text: "Hi Johan, what can I do for you?" },
      { role: "user", text: "Can you open the invoice for house 18 please, if we have one?" },
      { role: "assistant", text: "Here is 0010016 · CAPE ESTATES PAARL · House 18." },
      { role: "user", text: "What is still owing on that house?" },
      { role: "assistant", text: "House 18 still has the draft invoice open. Nothing has been sent." },
      { role: "user", text: "Show me the last quote for Cape Estates." },
      { role: "assistant", text: "The last Cape Estates quote is Q-2026-0018 for House 18." },
      { role: "user", text: "And the job for that house?" },
      { role: "assistant", text: "House 18 has an installation job booked. I can open it if you want." },
      { role: "user", text: "Open the invoice again." },
      {
        role: "assistant",
        text: "Here is 0010016 for CAPE ESTATES PAARL.",
        cards: [{
          kind: "invoice",
          id: "inv-0010016",
          title: "0010016",
          subtitle: "CAPE ESTATES PAARL · House 18",
          amount: "R18 800",
          status: "draft",
          date: "2 Nov 2026",
          href: "/admin/invoices/demo",
          lines: ["1 × HOUSE 18 - CAPE ESTATES PAARL"],
          share: { kind: "invoice", invoiceId: "inv-0010016", previewHref: "/admin/invoices/demo", email: "office@cape.example", phone: "0825550101", recipient: "CAPE ESTATES PAARL", subject: "Invoice 0010016", body: "Hi, invoice 0010016 is ready.", emailReady: true, whatsappReady: true },
        }],
      },
    ],
  },
  "chat-speaking": {
    phase: "speaking",
    level: 0.62,
    heard: "",
    reply: "Here is 0010016 for CAPE ESTATES PAARL.",
    home: false,
    turns: [
      { role: "assistant", text: "Hi Johan, what can I do for you?" },
      { role: "user", text: "Can you open the invoice for house 18 please, if we have one?" },
      { role: "assistant", text: "Here is 0010016 · CAPE ESTATES PAARL · House 18." },
      { role: "user", text: "What is still owing on that house?" },
      { role: "assistant", text: "House 18 still has the draft invoice open. Nothing has been sent." },
      { role: "user", text: "Show me the last quote for Cape Estates." },
      { role: "assistant", text: "The last Cape Estates quote is Q-2026-0018 for House 18." },
      { role: "user", text: "And the job for that house?" },
      { role: "assistant", text: "House 18 has an installation job booked. I can open it if you want." },
      { role: "user", text: "Open the invoice again." },
      {
        role: "assistant",
        text: "Here is 0010016 for CAPE ESTATES PAARL.",
        cards: [{
          kind: "invoice",
          id: "inv-0010016",
          title: "0010016",
          subtitle: "CAPE ESTATES PAARL · House 18",
          amount: "R18 800",
          status: "draft",
          date: "2 Nov 2026",
          href: "/admin/invoices/demo",
          lines: ["1 × HOUSE 18 - CAPE ESTATES PAARL"],
          share: { kind: "invoice", invoiceId: "inv-0010016", previewHref: "/admin/invoices/demo", email: "office@cape.example", phone: "0825550101", recipient: "CAPE ESTATES PAARL", subject: "Invoice 0010016", body: "Hi, invoice 0010016 is ready.", emailReady: true, whatsappReady: true },
        }],
      },
    ],
  },
  house18: {
    phase: "speaking",
    level: 0,
    heard: "",
    reply: "Here is 0010016 for CAPE ESTATES PAARL.",
    home: false,
    turns: [
      { role: "user", text: "Can you open the invoice for house 18 please, if we have one?" },
      {
        role: "assistant",
        text: "Here is 0010016 for CAPE ESTATES PAARL.",
        cards: [{
          kind: "invoice",
          id: "inv-0010016",
          title: "0010016",
          subtitle: "CAPE ESTATES PAARL · House 18",
          amount: "R18 800",
          status: "draft",
          href: "/admin/invoices/demo",
          share: { kind: "invoice", invoiceId: "inv-0010016", previewHref: "/admin/invoices/demo", emailReady: true, whatsappReady: true },
        }],
      },
    ],
  },
};

const noop = () => undefined;

export default function MandyDockHarness() {
  const [params] = useSearchParams();
  const shot = params.get("shot") || "home";
  const theme = params.get("theme") || "light";
  const desktop = params.get("desktop") === "1";
  const safe = params.get("safe") === "1";
  const row = SHOTS[shot] ?? SHOTS.home;
  const dark = theme === "dark";
  const interactive = shot === "home" || shot === "listening";
  const [phase, setPhase] = useState<MandyPhase>(row.phase);
  const [nudge, setNudge] = useState<MandyNudge | null>(row.nudge ?? null);
  const [turns, setTurns] = useState<MandyChatTurn[]>(row.turns || []);
  const [reply, setReply] = useState(row.reply);
  const [heard, setHeard] = useState(row.heard);
  const [toast, setToast] = useState<string | null>(row.toast ?? null);
  const [home, setHome] = useState(row.home !== false);
  const [muted, setMuted] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [typed, setTyped] = useState("");
  const [waitForFinish, setWaitForFinish] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    return () => {
      root.classList.remove("dark", "light");
    };
  }, [dark]);

  const showReply = (userText: string, replyText: string, cards: MandyCard[] = []) => {
    setHeard(userText);
    setReply(replyText);
    setTurns([
      { role: "user", text: userText },
      { role: "assistant", text: replyText, cards },
    ]);
    setHome(false);
    setPhase("idle");
  };

  if (shot === "fab") {
    return (
      <div
        className={`${dark ? "dark" : ""} relative min-h-screen overflow-hidden ${dark ? "bg-[#1a2332]" : "bg-[#d5dde5]"}`}
        data-testid="mandy-dock-harness"
      >
        <div className="p-6">
          <p className="text-sm font-semibold">Field Lynk</p>
          <p className="mt-2 max-w-xs text-sm opacity-80">Today’s jobs and quotes sit behind the Mandy button.</p>
        </div>
        <MandyFab onOpen={() => undefined} />
      </div>
    );
  }

  const view = (
    <MandyDockView
      embedded={!desktop}
      botName="Mandy"
      mode="default"
      phase={interactive ? phase : row.phase}
      level={row.level}
      heard={interactive ? heard : row.heard}
      reply={interactive ? reply : row.reply}
      choices={row.choices || []}
      confirm={row.confirm || null}
      typed={interactive ? typed : ""}
      muted={muted}
      micMuted={micMuted}
      live={interactive ? phase === "listening" || phase === "speaking" || phase === "thinking" || phase === "greeting" : row.phase === "listening" || row.phase === "speaking" || row.phase === "thinking"}
      step={row.step}
      today={row.today}
      nudge={interactive ? nudge : row.nudge}
      turns={interactive ? turns : row.turns}
      cards={row.cards}
      pending={row.pending}
      toast={interactive ? toast : row.toast}
      statusLine={row.statusLine}
      home={interactive ? home && turns.length === 0 : row.home}
      waitForFinish={waitForFinish}
      onToggleWaitForFinish={setWaitForFinish}
      onTyped={interactive ? setTyped : noop}
      onClose={noop}
      onNewChat={() => {
        setTurns([]);
        setReply("");
        setHeard("");
        setHome(true);
        setPhase("idle");
      }}
      onToggleMute={() => setMuted((m) => !m)}
      onMic={() => {
        if (!interactive) return;
        if (phase === "speaking" || phase === "thinking" || phase === "greeting") {
          setMicMuted(false);
          setPhase("listening");
          return;
        }
        if (micMuted || phase !== "listening") {
          setMicMuted(false);
          setPhase("listening");
          return;
        }
        setMicMuted(true);
        setPhase("idle");
      }}
      onSend={() => {
        const text = typed.trim() || heard.trim();
        if (!text) return;
        setTyped("");
        setHeard("");
        showReply(text, `Heard you: ${text}`);
      }}
      onChoice={noop}
      onConfirm={noop}
      onCancelConfirm={noop}
      onStop={noop}
      onReconnect={noop}
      onChip={(prompt) => showReply(prompt, `Here is what I found for “${prompt}”.`)}
      onTodayStat={(stat: MandyHomeStat) => showReply(HOME_STAT_PROMPTS[stat], homeStatFallback(stat, row.today))}
      onNudge={() => {
        if (!nudge) return;
        const details = reviewNudgeDetails(nudge);
        showReply(details.userText, details.reply, details.cards);
      }}
      onDismissNudge={() => {
        setNudge(null);
        setToast("Okay, I'll leave that for later.");
      }}
      onOpenCard={(card) => {
        if (card.href) showReply("Open", `Opened ${card.title}.`);
      }}
    />
  );

  return (
    <div
      className={`${dark ? "dark" : ""} flex min-h-screen items-center justify-center overflow-hidden ${desktop ? "p-0" : "p-0 sm:p-6"} ${dark ? "bg-[#101217]" : "bg-[#d5dde5]"}`}
      data-testid="mandy-dock-harness"
      style={safe ? { ["--mandy-safe-top" as string]: "47px", ["--mandy-safe-bottom" as string]: "34px" } : undefined}
    >
      {safe && (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[80] flex h-[47px] items-end justify-between px-6 pb-1 text-caption font-semibold text-white">
          <span>17:26</span>
          <span>iPhone</span>
        </div>
      )}
      {view}
    </div>
  );
}
