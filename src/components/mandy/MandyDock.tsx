/**
 * Mandy dock — dashboard voice assistant.
 *
 * Realtime (default): speech-to-speech on wss://api.x.ai/v1/realtime, voice carina,
 * server VAD. The browser holds only an ephemeral token from mandy-realtime.
 * A tool result that already has a sentence is spoken with force_message.
 *
 * Legacy (VITE_MANDY_REALTIME=0, and quote mode): mic → voice-quote-parse →
 * mandy-agent → one xAI TTS reply. Phone Mandy / Vapi is not this dock.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/hooks/useRole";
import { useSalesRep } from "@/hooks/useSalesRep";
import { usePlatformOwner } from "@/components/RequirePlatformOwner";
import { WavRecorder } from "@/lib/wavRecorder";
import { getAssistantContext, setAssistantContext } from "@/stores/assistantContextStore";
import { armUtteranceEnd, getMandyAudioContext, getMandyMicStream, playOnSharedAudio, releaseMandyMic, stopSharedAudio, unlockMandyVoiceFromTap, type SharedPlayback } from "@/lib/mandy/voiceUnlock";
import { playStartupChime, shouldPlayStartupChime } from "@/lib/mandy/startupChime";
import { openMandyVoice, useMandyDock, useMandyRegistry, useRegisterMandyActions } from "@/lib/mandy/registry";
import { clearMandyConversation, loadMandyConversation, saveMandyConversation } from "@/lib/mandy/conversationMemory";
import { firstNameFrom, greetingForOpen, isSignOffUtterance, markSignedOff, signOffLine, topicFromLastTurn, type GreetingHook } from "@/lib/mandy/openGreeting";
import { prepareAndUploadAttachment, refsOnly, validateIncomingFiles, type PendingAttachment } from "@/lib/mandy/attachments";
import { drawingCard, makeAttachmentHandlers } from "@/lib/mandy/attachmentActions";
import { listOpenDesignJobs, markDesignAnnounced, statusLabel } from "@/lib/mandy/designJobs";
import { CONFIRM_REQUIRED, toolsFor, type MandyChoice, type MandyResult } from "@/lib/mandy/actions";
import { routeVoiceCommand, gateRoute } from "@/lib/mandy/router";
import { gateDecision, gatePlan, getMandyQuoteStatus } from "@/lib/mandy/gate";
import { runPlanSteps, planReportText, type PlanStep } from "@/lib/mandy/quoteEdits";
import type { PlanPreview } from "@/lib/mandy/planPreview";
import { parseMultiEdit } from "@/lib/mandy/multiEdit";
import { parseLabourIntent, mapLabourTool } from "@/lib/mandy/labourParse";
import { parseInstallCommand } from "@/lib/mandy/installEdits";
import { parseQuoteIntent } from "@/lib/mandy/quoteIntent";
import { guardClaimedChange, unknownToolMessage } from "@/lib/mandy/honesty";
import { honestMessage, routeReached, finalReplyFrom } from "@/lib/mandy/verify";
import { BUILD_ID, staleWriteRefusal, useBuildStatus, checkForNewBuild, softReload, STALE_WRITE_MESSAGE, hasUnsavedChanges } from "@/lib/buildInfo";
import { touchedPatch } from "@/lib/mandy/pronouns";
import { useMandyGo } from "@/lib/mandy/go";
import { useAssistantConfig } from "@/hooks/useAssistantConfig";
import { formatForSpeech, formatReplyText } from "@/lib/mandy/speech";
import { useWorkflowMandyActions } from "@/components/mandy/MandyWorkflowActions";
import { greetThenListen } from "@/lib/mandy/greetThenListen";
import { greetingFor } from "@/lib/mandy/greetingFor";
import { HOME_STAT_PROMPTS, homeStatFallback, reviewNudgeDetails, type MandyHomeStat } from "@/lib/mandy/homeActions";
import { clientDisplayName, isHighConfidence } from "@/lib/voiceClientMatch";
import { createDraftQuoteForCustomer } from "@/lib/createDraftQuote";
import { ADD_NEW_CLIENT_CHOICE, buildFindClientResult } from "@/lib/mandy/clientChoices";
import { searchClientsForVoice } from "@/lib/mandy/clientLookup";
import { latestQuoteQuery } from "@/lib/mandy/latestQuote";
import { parseRecencyIntent, recencyAction, isRecencyRef } from "@/lib/mandy/recencyIntent";
import { pickWarmFemaleVoice } from "@/lib/mandy/synthVoice";
import { MandyRealtimeSession, type RealtimeGrant } from "@/lib/mandy/realtimeClient";
import { mandyRealtimeEnabled, modelChoiceLabels, sayInChatPanel, spokenPanelLine, type MandyPhase } from "@/lib/mandy/realtimeTurn";
import { MandyDockView, MandyFab } from "@/components/mandy/MandyDockView";
import type { MandyCard, MandyChatTurn, MandyNudge, MandyPending, MandyToday } from "@/lib/mandy/assistantUi";
import { fallbackRoute } from "@/lib/mandy/honestFallback";
import { applyVoiceConfirm, isStopUtterance, matchSpokenChoice, noteMandyTurn } from "@/lib/mandy/dayVoice";
import { loadWaitForFinish, readWaitForFinishCache, saveWaitForFinish, waitForFinishUtterance } from "@/lib/mandy/waitForFinish";
import { APP_ROUTES } from "@/lib/mandy/appRoutes";
import { parseNavigateUtterance, runNavigateTo } from "@/lib/mandy/navigateTo";
import { makeNavSearch } from "@/lib/mandy/navigateSearch";
import { quotePickerLabel, searchCompanyQuotes, spokenDocQuery } from "@/lib/mandy/documentLookup";
import { attachAssistantCards, attachWorkingFiller, commitUserTurn, dropWorkingFillers } from "@/lib/mandy/chatTurns";
import {
  chatAddItem, chatAddNote, chatEditNote, chatSetLinePrice, chatSetQty, chatSetQuoteFollowup, chatSetQuoteSummary, chatUpdateInvoice, chatVoidInvoice,
  isQuoteOrInvoiceRoute, openInvoiceInChat, openQuoteInChat, recordIdFromRoute, shareQuoteOrInvoicePdf,
} from "@/lib/mandy/chatDocument";

const MAX_STEPS = 4;
type Phase = MandyPhase;
type Msg = Record<string, unknown>;

const QUOTE_TOOLS_PROBE = "read_quote_total";
/** Handlers that may read the raw transcript (args.__utterance; stripped before audit). */
const UTTERANCE_TOOLS = new Set(["set_labour_hours", "edit_install"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ───────────── global (non-quote) actions ───────────── */
function useGlobalMandyActions(refs: {
  designJobRef: { current: string | null };
  pendingAttachRef: { current: PendingAttachment[] };
}) {
  const go = useMandyGo();
  const navigate = go;
  const { user } = useAuth();
  const { roles, loading: roleLoading } = useRole();
  const sales = useSalesRep();
  const platform = usePlatformOwner();
  const ownerQ = useQuery({
    queryKey: ["is-my-company-owner", user?.id],
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_my_company_owner");
      if (error) return false;
      return data === true;
    },
  });
  const navSearch = useRef(makeNavSearch(supabase));

  const openQuote = (q: { id: string; quote_number?: string | null; customer_name?: string | null }): Promise<MandyResult> => openQuoteInChat(q);

  /** Same default sort as the Quotes list: non-superseded, newest created first. */
  const openLatest = async (): Promise<MandyResult> => {
    const { data, error } = await latestQuoteQuery();
    if (error) return { ok: false, message: `Could not load quotes: ${error.message}` };
    if (!data?.length) return { ok: false, message: "No quotes found." };
    return openQuote(data[0]);
  };

  useRegisterMandyActions({
    open_last_quote: async () => openLatest(),
    open_latest_quote: async () => openLatest(),
    open_quote: async ({ ref, client, query, quote_id }) => {
      if (quote_id) {
        const { data } = await supabase.from("quotes").select("id, quote_number, customer_name").eq("id", quote_id).maybeSingle();
        return data ? openQuote(data) : { ok: false, message: "That quote is no longer available." };
      }
      if ((!ref && !client && !query) || isRecencyRef(ref) || isRecencyRef(client) || isRecencyRef(query)) return openLatest();
      const spoken = spokenDocQuery(query, ref, client);
      let data: any[] = [];
      try {
        data = await searchCompanyQuotes(supabase, spoken, 8);
      } catch (e: any) {
        return { ok: false, message: e?.message || "Could not load quotes." };
      }
      if (!data?.length) return { ok: false, message: `No quote matching ${spoken}.` };
      if (data.length === 1) return openQuote(data[0] as { id: string; quote_number?: string | null; customer_name?: string | null });
      return {
        ok: true,
        message: `${data.length} quotes match. Waiting for the user to tap one.`,
        choices: data.map((d) => ({ label: quotePickerLabel(d), action: "open_quote", args: { quote_id: d.id } })),
      };
    },
    find_client: async ({ query }) => {
      const q = String(query || "").trim();
      if (!q) return { ok: false, message: "No name given.", choices: [ADD_NEW_CLIENT_CHOICE] };
      const ranked = await searchClientsForVoice(q, {
        rpc: async (fn, args) => {
          const { data, error } = await supabase.rpc(fn as "search_customers", args as { search_term: string; max_results: number });
          return { data: data || [], error };
        },
        recentCustomers: async () => {
          const { data, error } = await supabase.from("customers").select("id, first_name, last_name, company_name, is_company, phone, email, primary_address_line1, city, status").order("updated_at", { ascending: false }).limit(80);
          return { data: data || [], error };
        },
      });
      const exact = ranked.length === 1 && isHighConfidence(q, ranked[0]);
      const res = buildFindClientResult(q, ranked.map((c) => ({ id: c.id, name: clientDisplayName(c) })), exact);
      if (res.openClientId) {
        const name = String((res.data as any)?.name || "");
        setAssistantContext({ selected_customer_id: res.openClientId, selected_customer_name: name });
        navigate(`/admin/customers/${res.openClientId}`);
      }
      const { openClientId: _o, ...out } = res;
      return out;
    },
    open_client: async ({ client_id, name }) => {
      setAssistantContext({ selected_customer_id: client_id, selected_customer_name: name });
      navigate(`/admin/customers/${client_id}`);
      return { ok: true, message: `Opened ${name}.`, data: { client_id, name, route: `/admin/customers/${client_id}` } };
    },
    add_new_client: async () => {
      navigate("/admin/customers?new=1");
      return { ok: true, message: "Opened clients — add the new client there.", data: { route: "/admin/customers?new=1" } };
    },
    select_client: async ({ client_id, name }) => {
      setAssistantContext({ selected_customer_id: client_id, selected_customer_name: name });
      return { ok: true, message: `Selected ${name}. Say “new quote” to start one.` };
    },
    navigate_to: async (args) => {
      let landed = "";
      const result = await runNavigateTo(args || {}, {
        actor: {
          ready: !roleLoading && !sales.loading && !platform.loading,
          roles,
          salesRep: sales.isSalesRep,
          platformOwner: platform.isPlatformOwner,
          companyOwner: ownerQ.isLoading ? null : ownerQ.data === true,
        },
        routes: APP_ROUTES,
        search: navSearch.current,
        go: (path) => {
          landed = path;
          if (!isQuoteOrInvoiceRoute(path)) go(path);
        },
      });
      const rec = landed ? recordIdFromRoute(landed) : null;
      if (result.ok && rec?.kind === "quote") return openQuoteInChat({ id: rec.id });
      if (result.ok && rec?.kind === "invoice") return openInvoiceInChat({ id: rec.id });
      return result;
    },
    create_quote_for_client: async ({ client_id }) => {
      if (!user?.id) return { ok: false, message: "Not signed in." };
      const { data: c } = await supabase.from("customers").select("id, name, company_name").eq("id", client_id).maybeSingle();
      if (!c) return { ok: false, message: "That client was not found." };
      const write = async () => {
        const id = await createDraftQuoteForCustomer(user.id, c.id, c.name || c.company_name);
        return openQuoteInChat({ id, customer_name: c.name || c.company_name });
      };
      if (refs.designJobRef.current || refs.pendingAttachRef.current.length) {
        return {
          ok: true,
          message: `Awaiting confirmation to create a draft quote for ${c.name || c.company_name}.`,
          confirm: { summary: `Create a draft quote for ${c.name || c.company_name}?`, run: write },
        };
      }
      return write();
    },
    set_qty: async (args) => chatSetQty(args || {}),
    set_line_price: async (args) => chatSetLinePrice(args || {}),
    add_note: async (args) => chatAddNote(args || {}),
    edit_note: async (args) => chatEditNote(args || {}),
    add_item_to_area: async (args) => chatAddItem(args || {}),
    set_quote_followup: async (args) => chatSetQuoteFollowup(args || {}),
    set_quote_summary: async (args) => chatSetQuoteSummary(args || {}),
    update_invoice: async (args) => chatUpdateInvoice(args || {}),
    void_invoice: async (args) => chatVoidInvoice(args || {}),
    generate_quote_pdf: async () => {
      const id = getAssistantContext().open_quote_id;
      if (!id) return { ok: false, message: "Open the quote in chat first." };
      const card = { kind: "quote", id, title: getAssistantContext().open_quote_number || "Quote" };
      const pdf = await shareQuoteOrInvoicePdf(card);
      return { ok: pdf.ok, message: pdf.message };
    },
  });
}

/* ───────────── speech out: exactly one utterance per turn ───────────── */
function useSpeaker(muted: boolean) {
  const lastRef = useRef<{ text: string; at: number } | null>(null);
  const onEndedRef = useRef<(() => void) | null>(null);
  const setOnReplyEnded = useCallback((fn: (() => void) | null) => { onEndedRef.current = fn; }, []);
  const [ttsCalls, setTtsCalls] = useState(0);
  const tokenRef = useRef(0); // per-utterance: cancel() bumps it so a cancelled reply never re-arms the mic
  const handleRef = useRef<SharedPlayback | null>(null);

  const cancel = useCallback(() => {
    tokenRef.current++;
    handleRef.current?.cancel();
    handleRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const speak = useCallback(async (text: string) => {
    cancel();
    const token = tokenRef.current;
    let fired = false;
    const end = () => { if (fired || tokenRef.current !== token) return; fired = true; onEndedRef.current?.(); };
    const t = formatForSpeech(text).trim();
    if (!t || muted) { end(); return; }
    const now = Date.now();
    if (lastRef.current && lastRef.current.text === t && now - lastRef.current.at < 4000) { end(); return; } // dedupe
    lastRef.current = { text: t, at: now };
    setTtsCalls((n) => n + 1);
    const { data, error } = await supabase.functions.invoke("mandy-agent", { body: { action: "tts", text: t, client_build: BUILD_ID } });
    if (tokenRef.current !== token) return;
    const d = data as { audio_base64?: string; mime?: string; spoken?: string } | null;
    if (!error && d?.audio_base64) {
      const h = playOnSharedAudio(`data:${d.mime || "audio/mpeg"};base64,${d.audio_base64}`, { startTimeoutMs: 2500 });
      handleRef.current = h;
      if (await h.started) { void h.ended.then(end); return; }
      if (tokenRef.current !== token) return;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const said = d?.spoken || t;
      const u = new SpeechSynthesisUtterance(said);
      const voices = window.speechSynthesis.getVoices();
      u.rate = 1.0;
      const picked = pickWarmFemaleVoice(voices);
      u.voice = (picked ? voices.find((v) => v.name === picked.name && v.lang === picked.lang) : null) || null;
      armUtteranceEnd(u, said.length, end);
      window.speechSynthesis.speak(u);
    } else {
      end();
    }
  }, [cancel, muted]);

  return { speak, cancel, ttsCalls, setOnReplyEnded };
}

/* ───── greeting audio (Grok TTS, cached per page load, per user+text) ───── */
const greetingCache = new Map<string, Promise<ArrayBuffer>>();
const ttsReady = () => typeof window !== "undefined";
function prefetchGreeting(cacheKey: string, text: string): Promise<ArrayBuffer> {
  let bytes = greetingCache.get(cacheKey);
  if (!bytes) {
    const p = (async () => {
      const { data, error } = await supabase.functions.invoke("mandy-agent", { body: { action: "tts", text, client_build: BUILD_ID } });
      const b64 = (data as { audio_base64?: string } | null)?.audio_base64;
      if (error || !b64) throw new Error("no greeting audio");
      const bin = atob(b64); const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    })();
    bytes = p;
    greetingCache.set(cacheKey, p);
    p.catch(() => { if (greetingCache.get(cacheKey) === p) greetingCache.delete(cacheKey); }); // retry on next open
  }
  return bytes;
}

export default function MandyDock() {
  const { user } = useAuth();
  const { open, setOpen } = useMandyDock();
  const go = useMandyGo();
  const registry = useMandyRegistry();
  const { companyId, cfg: assistantCfg } = useAssistantConfig();
  const pendingAttachRef = useRef<PendingAttachment[]>([]);
  const designJobRef = useRef<string | null>(null);
  useGlobalMandyActions({ designJobRef, pendingAttachRef });
  useWorkflowMandyActions();

  const [phase, setPhase] = useState<Phase>("idle");
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState(false);
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [typed, setTyped] = useState("");
  const [muted, setMuted] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [waitForFinish, setWaitForFinish] = useState(false);
  const waitForFinishRef = useRef(false);
  const [choices, setChoices] = useState<MandyChoice[]>([]);
  const [step, setStep] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ summary: string; lines?: string[]; danger?: boolean; run: () => Promise<MandyResult> } | null>(null);
  const [today, setToday] = useState<MandyToday | null>(null);
  const [nudge, setNudge] = useState<MandyNudge | null>(null);
  const [turns, setTurns] = useState<MandyChatTurn[]>([]);
  const [cards, setCards] = useState<MandyCard[]>([]);
  const [pending, setPending] = useState<MandyPending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [homeReady, setHomeReady] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [designBadge, setDesignBadge] = useState(false);
  pendingAttachRef.current = attachments;
  const chatAttachRef = useRef<PendingAttachment[]>([]);
  useRegisterMandyActions(makeAttachmentHandlers({
    companyId,
    userId: user?.id ?? null,
    pending: () => pendingAttachRef.current,
    conversationAttachments: () => chatAttachRef.current,
    activeJobId: () => designJobRef.current,
    setActiveJobId: (id) => { designJobRef.current = id; },
  }));
  const turnsRef = useRef<MandyChatTurn[]>([]);
  turnsRef.current = turns;
  const pendingCardsRef = useRef<MandyCard[]>([]);
  const greetedOnceRef = useRef(false);
  const hydratedRef = useRef(false);
  const companyIdRef = useRef(companyId);
  companyIdRef.current = companyId;
  const confirmRef = useRef<typeof confirm>(null);
  const choicesRef = useRef<MandyChoice[]>([]);
  confirmRef.current = confirm;
  choicesRef.current = choices;
  const runConfirmRef = useRef<() => Promise<void>>(async () => undefined);
  const { speak, cancel, setOnReplyEnded } = useSpeaker(muted);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const autoSpokeRef = useRef(false);
  const todayRef = useRef(today);
  const nudgeRef = useRef(nudge);
  todayRef.current = today;
  nudgeRef.current = nudge;

  // Dock opens on an old build: reload now if nothing is unsaved, else ask to save first.
  useEffect(() => {
    if (!open || import.meta.env.DEV) return;
    let off = false;
    void checkForNewBuild().then((stale) => {
      if (off || !stale) return;
      if (!hasUnsavedChanges()) softReload();
      else setReply(STALE_WRITE_MESSAGE);
    });
    return () => { off = true; };
  }, [open]);

  const historyRef = useRef<Msg[]>([]);
  const busyRef = useRef(false);
  const recRef = useRef<WavRecorder | null>(null);
  const voiceModeRef = useRef(false);
  const realtimeRef = useRef<MandyRealtimeSession | null>(null);
  const executeRef = useRef<(name: string, args: Record<string, any>, opts?: { waitForQuoteTools?: boolean }) => Promise<MandyResult>>(async () => ({ ok: false, message: "" }));

  /** Raw transcript of the current turn (handlers read it when the model drops a number). */
  const utterRef = useRef("");
  const audit = (tool: string, args: unknown, r: MandyResult, reply?: string) => {
    const { __utterance: _u, ...clean } = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
    const logArgs = { ...clean, utterance: utterRef.current.slice(0, 300) || null, ...(reply != null ? { reply: reply.slice(0, 300) } : {}) };
    void supabase.functions.invoke("mandy-agent", { body: { action: "audit", client_build: BUILD_ID, tool, args: logArgs, result: { message: r.message, data: r.data ?? null }, ok: r.ok } });
  };

  const execute = useCallback(async (name: string, args: Record<string, any>, opts?: { waitForQuoteTools?: boolean }): Promise<MandyResult> => {
    const h = registry?.get(name);
    if (!h) {
      const mapped = mapLabourTool(name, args || {});
      if (mapped && registry?.get(mapped.action)) return execute(mapped.action, mapped.args, opts);
      return { ok: false, message: unknownToolMessage(name, !!registry?.get(QUOTE_TOOLS_PROBE)) };
    }
    if (UTTERANCE_TOOLS.has(name) && utterRef.current) args = { ...(args || {}), __utterance: utterRef.current };
    try {
      const r = await h(args || {});
      if (CONFIRM_REQUIRED.has(name) && !args?.__plan && r.ok && !r.confirm && !r.choices) {
        // Safety: destructive actions must come back as a confirm card.
        return { ok: false, message: `${name} needs an on-screen confirmation and was not run.` };
      }
      const route = (r.data as any)?.route;
      const stayInChat = (r.data as { stay_in_chat?: boolean } | undefined)?.stay_in_chat === true || (typeof route === "string" && isQuoteOrInvoiceRoute(route));
      if (r.ok && !r.choices && !r.confirm && typeof route === "string" && r.verified === undefined) {
        if (stayInChat) r.verified = true;
        else {
          await sleep(60);
          r.verified = routeReached(route, window.location.pathname, window.location.search);
        }
      }
      if (r.ok && !r.choices && !r.confirm && typeof route === "string" && !stayInChat) {
        useMandyDock.getState().setOpen(false);
      }
      audit(name, args, r);
      if (r.ok && !r.choices && !r.confirm) setAssistantContext(touchedPatch(r.data));
      if (opts?.waitForQuoteTools !== false && /^(open_quote|open_last_quote|open_latest_quote|open_top_quote|create_quote_for_client)$/.test(name) && r.ok && !r.choices && !(r.data as { stay_in_chat?: boolean } | undefined)?.stay_in_chat) {
        // Legacy turns wait so the next model step can see quote tools. Realtime passes false
        // and only waits if a later tool in the same request still needs the page.
        for (let i = 0; i < 40 && !registry?.get(QUOTE_TOOLS_PROBE); i++) await sleep(100);
      }
      return r;
    } catch (e) {
      const r = { ok: false, message: e instanceof Error ? e.message : "That failed." };
      audit(name, args, r);
      return r;
    }
  }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps
  executeRef.current = execute;

  /** Multi-step plan → ONE Confirm card with a dry-run preview. Nothing runs until Confirm. */
  const preparePlan = useCallback(async (steps: PlanStep[], confidence: number): Promise<string> => {
    const g = gatePlan(steps, confidence, { quoteStatus: getMandyQuoteStatus() });
    if (g.kind === "block") return g.reason!;
    const summary = steps.map((s, i) => `${i + 1}. ${s.action.replace(/_/g, " ")}`).join(", ");
    if (g.kind === "chips") {
      setChoices([{ label: `Plan: ${summary}`, action: "__plan", args: { steps } }]);
      return "Not sure I got all of that — tap the plan to review it, or say it again.";
    }
    const pv = registry?.get("__preview_plan");
    if (!pv) return "Open the quote first, then say that again.";
    const r = await pv({ steps });
    const p = r.data?.preview as PlanPreview | undefined;
    if (!r.ok || !p) return r.message || "I couldn't work out that plan.";
    if (p.pick) {
      setChoices(p.pick.options.map((o) => ({
        label: o.label, action: "__plan",
        args: { steps: steps.map((s, i) => (i === p.pick!.step ? { ...s, args: { ...s.args, product_id: o.id } } : s)) },
      })));
      return `Which model? Tap one and I'll show the whole plan (${steps.length} steps) to confirm.`;
    }
    if (p.error) return `Step ${p.errorStep}: ${p.error} Nothing was changed.`;
    const money = (n: number) => `R${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    setConfirm({
      summary: `Run ${steps.length} steps? Total ${money(p.before)} → ${money(p.after)} incl. VAT.`,
      lines: p.lines.map((l) => `${l.step}. ${l.label}${l.qty != null ? ` · ${l.qty}` : ""}${l.price != null ? ` · ${money(l.price)}` : ""}`),
      run: async () => {
        await registry?.get("__begin_undo")?.({});
        const rep = await runPlanSteps(steps, (s) => execute(s.action, { ...s.args, __plan: true }));
        if (rep.ran > 0) await registry?.get("__commit_undo")?.({ label: `the ${rep.ran}-step plan` });
        return { ok: rep.failedAt == null, message: planReportText(rep), data: { ran: rep.ran, total: rep.total } };
      },
    });
    return `Plan ready: ${steps.length} steps, total ${money(p.before)} to ${money(p.after)} incl. VAT. Tap Confirm to run it.`;
  }, [execute, registry]);

  const runTurn = useCallback(async (text: string) => {
    const t = text.trim();
    if (!t) return;
    if (isStopUtterance(t)) {
      realtimeRef.current?.interrupt();
      cancel();
      stopSharedAudio();
      busyRef.current = false;
      setConfirm(null);
      setChoices([]);
      setStep(null);
      setReply("Stopped.");
      setPhase("idle");
      return;
    }
    if (busyRef.current) return;
    const voice = applyVoiceConfirm(!!confirmRef.current, t);
    if (voice === "run") { await runConfirmRef.current(); return; }
    if (voice === "cancel") {
      setConfirm(null);
      setReply("Cancelled — nothing was changed.");
      setPhase("speaking");
      await speak("Cancelled. Nothing was changed.");
      return;
    }
    busyRef.current = true;
    cancel();
    const hadPendingCard = !!confirmRef.current;
    setHeard(t);
    utterRef.current = t;
    setChoices([]);
    setConfirm(null);
    setPhase("working");
    const msgs: Msg[] = [...historyRef.current.slice(-8)];
    let final = "";
    let lastUnverified = false;
    const results: MandyResult[] = [];
    const writes: boolean[] = [];
    let planTurn = false;
    const isWrite = (a?: string) => !!a && !/^(read_|show_|list_|open_|find_|search_|get_|navigate_)/.test(a);
    try {
      // Before any write tool: make sure this tab is not an old build.
      if (!import.meta.env.DEV) await checkForNewBuild();
      // Deterministic multi-edit pre-parse: 2+ clauses → ONE local plan card, no model needed.
      // Quote mode: the whole utterance → Grok plan → breakdown card on the page (nothing written until Confirm).
      const recency = parseRecencyIntent(t);
      if (recency) {
        const action = recencyAction(recency);
        const r = await execute(action, recency.sent ? { sent: true } : {});
        if (r.choices?.length) setChoices(r.choices);
        if (r.cards?.length) setCards(r.cards);
        results.push(r);
        writes.push(false);
        final = finalReplyFrom(results, "");
      }
      const navHit = !recency && !!parseNavigateUtterance(t);
      if (navHit) {
        const r = await execute("navigate_to", { utterance: t });
        if (r.ok && typeof (r.data as { route?: string } | undefined)?.route === "string") useMandyDock.getState().setMode("default");
        if (r.choices?.length) setChoices(r.choices);
        results.push(r);
        writes.push(false);
        final = finalReplyFrom(results, "");
      }
      const sceneOn = !navHit && useMandyDock.getState().mode === "quote" && !!registry?.get("quote_scene");
      const exitQuote = sceneOn && /^(exit|leave|stop|end)\s+(the\s+)?quote\s+mode\b/i.test(t);
      if (exitQuote) { useMandyDock.getState().setMode("default"); final = "Quote mode off."; }
      const scene = sceneOn && !exitQuote;
      if (scene) {
        planTurn = true;
        const staleMsg = staleWriteRefusal("quote_scene", useBuildStatus.getState().stale);
        if (staleMsg) final = staleMsg;
        else { const r = await execute("quote_scene", { transcript: t }); results.push(r); final = r.message; }
      }
      const local = !navHit && !sceneOn && registry?.get("__preview_plan") ? parseMultiEdit(t) : null;
      if (local) {
        planTurn = true;
        const staleMsg = staleWriteRefusal("run_plan", useBuildStatus.getState().stale);
        final = staleMsg || await preparePlan(local, 1);
      }
      // Deterministic single labour command: straight to set_labour_hours, no model.
      // A bare "cancel / clear / start over" only cancels a pending card; otherwise quote intents route.
      const qi = !navHit && !sceneOn && !local && !parseInstallCommand(t) ? parseQuoteIntent(t, { pendingCard: hadPendingCard }) : null;
      if (qi?.action === "cancel_pending") final = "Cancelled — nothing was changed.";
      const lab = !navHit && !sceneOn && !local && !qi ? parseLabourIntent(t) : null;
      if (lab) {
        if (!registry?.get(lab.action)) final = "Open the quote first, then say that again.";
        else {
          const staleMsg = staleWriteRefusal(lab.action, useBuildStatus.getState().stale);
          if (staleMsg) final = staleMsg;
          else {
            const r = await execute(lab.action, lab.args as Record<string, any>);
            if (r.choices?.length) setChoices(r.choices);
            if (r.confirm) setConfirm(r.confirm);
            results.push(r); writes.push(lab.action !== "read_labour");
            final = finalReplyFrom(results, "");
          }
        }
      }
      const inst = !navHit && !sceneOn && !local && !qi && !lab ? parseInstallCommand(t) : null;
      if (inst) {
        if (!registry?.get("edit_install")) final = "Open the quote first, then say that again.";
        else {
          const staleMsg = staleWriteRefusal("edit_install", useBuildStatus.getState().stale);
          if (staleMsg) final = staleMsg;
          else {
            const r = await execute("edit_install", inst as Record<string, any>);
            if (r.choices?.length) setChoices(r.choices);
            if (r.confirm) setConfirm(r.confirm);
            results.push(r); writes.push(true);
            final = finalReplyFrom(results, "");
          }
        }
      }
      const quick = !lab && !inst && qi && qi.action !== "cancel_pending" ? qi : null;
      if (quick) {
        if (!registry?.get(quick.action)) final = "Open the quote first, then say that again.";
        else {
          const staleMsg = staleWriteRefusal(quick.action, useBuildStatus.getState().stale);
          if (staleMsg) final = staleMsg;
          else {
            const r = await execute(quick.action, quick.args as Record<string, any>);
            if (r.choices?.length) setChoices(r.choices);
            if (r.confirm) setConfirm(r.confirm);
            results.push(r); writes.push(true);
            final = finalReplyFrom(results, "");
          }
        }
      }
      for (let step = 0; !navHit && !sceneOn && !local && !lab && !inst && !qi && step <= MAX_STEPS; step++) {
        const r0 = await routeVoiceCommand({
          transcript: step === 0 ? t : "",
          history: msgs,
          tools: toolsFor(registry?.names() || []),
          context: getAssistantContext() as Record<string, unknown>,
          forceText: step === MAX_STEPS,
          attachments: step === 0 ? refsOnly(chatAttachRef.current.length ? chatAttachRef.current : pendingAttachRef.current) : undefined,
        });
        if (step === 0) msgs.push({ role: "user", content: t });
        if (r0.stale) { useBuildStatus.getState().setLatest("server-newer"); final = r0.text || ""; break; }
        if (r0.error) { final = `Sorry, I couldn't reach my brain: ${r0.error}`; break; }
        if (r0.args && "__plan" in r0.args) delete (r0.args as any).__plan; // only the plan Confirm may set it
        if (step === 0 && !r0.plan) {
          const fb = fallbackRoute({ transcript: t, proposed: r0.action, available: registry?.names() || [] });
          if (fb.speak && !fb.action) { final = fb.speak; break; }
          if (fb.action && fb.action !== r0.action) {
            r0.action = fb.action;
            r0.args = { ...(r0.args || {}), ...fb.args };
            r0.confidence = Math.max(r0.confidence || 0, 0.9);
          }
        }
        const staleMsg = staleWriteRefusal(r0.plan ? "run_plan" : r0.action, useBuildStatus.getState().stale || (r0.action && !import.meta.env.DEV ? await checkForNewBuild() : false));
        if (staleMsg) { final = staleMsg; break; }
        if (r0.plan) {
          planTurn = true;
          const out = await preparePlan(r0.plan, r0.confidence);
          final = out;
          break;
        }
        if (r0.action) {
          const tier = gateDecision(r0.action, r0.confidence, { quoteStatus: getMandyQuoteStatus() });
          if (tier.kind === "block") { final = tier.reason!; break; }
          if (tier.kind === "chips") {
            // Not sure enough — never run it. One-tap chip + one-line question.
            const gate = gateRoute(r0, tier.threshold);
            setChoices([gate.choice!]);
            final = gate.question!;
            break;
          }
          let r: MandyResult;
          if (tier.kind === "confirm" && !CONFIRM_REQUIRED.has(r0.action)) {
            // Gate-level confirm (e.g. below floor): wrap the handler in a Confirm card.
            const a = r0.action, args = r0.args;
            r = { ok: true, message: `Awaiting on-screen confirmation for ${a.replace(/_/g, " ")}.`, confirm: { summary: `Run ${a.replace(/_/g, " ")}?`, run: () => execute(a, args) } };
          } else {
            r = await execute(r0.action, r0.args);
          }
          if (r.choices?.length) setChoices(r.choices);
          if (r.confirm) setConfirm(r.confirm);
          results.push(r); writes.push(isWrite(r0.action));
          lastUnverified = r.verified === false;
          msgs.push(r0.assistantMessage!, {
            role: "tool",
            tool_call_id: r0.callId,
            content: JSON.stringify({
              ok: r.ok,
              result: honestMessage(r),
              ...(r.verified === false ? { verified_on_screen: false } : {}),
              ...(r.data ? { data: r.data } : {}),
              ...(r.choices?.length ? { choices: modelChoiceLabels(r0.action, r.choices) } : {}),
              ...(r.confirm ? { awaiting_confirmation: r.confirm.summary } : {}),
            }),
          });
          continue;
        }
        final = finalReplyFrom(results, r0.text || "");
        break;
      }
    } finally {
      busyRef.current = false;
    }
    if (!final && results.length) final = finalReplyFrom(results, "");
    if (!final) final = "I couldn't finish that — nothing more was done.";
    if (!planTurn) final = guardClaimedChange(final, results, writes);
    if (lastUnverified && !/confirm it on screen/i.test(final)) final = honestMessage({ ok: true, message: final, verified: false });
    final = formatReplyText(final);
    final = sayInChatPanel(final);
    if (results.some((r) => r.confirm) || /tap confirm/i.test(final)) final = spokenPanelLine(final, "confirm");
    else if (results.some((r) => r.choices?.length) || /tap one|tap the plan/i.test(final)) final = spokenPanelLine(final, "choices");
    historyRef.current = [...historyRef.current, { role: "user", content: t }, { role: "assistant", content: final }].slice(-8);
    noteMandyTurn(t, final);
    // One review row per turn: what the user said + what Mandy finally said (text-only answers included).
    audit("reply", { tools: results.length }, { ok: true, message: final }, final);
    setReply(final);
    setPhase("speaking");
    await speak(final); // stays on Speaking until playback actually ends
  }, [cancel, execute, preparePlan, registry, speak]);

  const say = async (text: string) => {
    if (realtimeRef.current) realtimeRef.current.speakLine(text);
    else await speak(text);
  };

  const pickChoice = async (c: MandyChoice) => {
    utterRef.current = "";
    setChoices([]);
    setPhase("working");
    if (c.action === "__plan") {
      const msg = formatReplyText(await preparePlan((c.args.steps as PlanStep[]) || [], 1));
      setReply(msg); setPhase("speaking"); await say(msg); return;
    }
    const r = await execute(c.action, c.args);
    if (r.choices?.length) setChoices(r.choices);
    if (r.confirm) setConfirm(r.confirm);
    const plain = formatReplyText(honestMessage(r));
    const msg = r.confirm ? spokenPanelLine(plain, "confirm") : r.choices?.length ? spokenPanelLine(plain, "choices") : sayInChatPanel(plain);
    setReply(msg);
    setPhase("speaking");
    await say(msg);
  };

  const runConfirm = async () => {
    const c = confirm;
    if (!c) return;
    setConfirm(null);
    setPhase("working");
    const r = await c.run();
    audit("confirmed", { summary: c.summary }, r);
    const msg = formatReplyText(honestMessage(r));
    setReply(msg);
    if (r.cards?.length) {
      setCards(r.cards);
      setTurns((cur) => attachAssistantCards(cur, msg, r.cards));
    } else if (msg) {
      setTurns((cur) => attachAssistantCards(cur, msg, undefined));
    }
    setPhase("speaking");
    await say(msg);
  };
  runConfirmRef.current = runConfirm;

  /* ───────────── mic ───────────── */
  const stopListening = useCallback(async () => {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    setLevel(0);
    setPhase("hearing");
    try {
      const { base64, bytes } = await rec.stop();
      if (bytes < 2048) { setPhase("idle"); return; }
      const { data, error } = await supabase.functions.invoke("voice-quote-parse", { body: { action: "transcribe", audio: base64 } });
      const text = String((data as { transcript?: string })?.transcript ?? "").trim();
      if (error || !text) { setPhase("idle"); setReply(error ? "I couldn't hear that — try again." : "Nothing was picked up."); return; }
      await runTurn(text);
    } catch {
      setPhase("idle");
    }
  }, [runTurn]);
  const stopRef = useRef(stopListening);
  stopRef.current = stopListening;

  const startListening = async () => {
    if (recRef.current || busyRef.current) return;
    cancel();
    stopSharedAudio();
    try {
      const rec = new WavRecorder();
      // Reuse the mic + AudioContext unlocked in the tap (iOS keeps a fresh context suspended).
      const stream = await getMandyMicStream();
      const context = getMandyAudioContext() ?? undefined;
      await rec.start({ silenceMs: 1300, onSilence: () => void stopRef.current(), onLevel: (n) => setLevel(n) }, { stream, context });
      if (!openRef.current) { rec.cancel(); return; }
      recRef.current = rec;
      voiceModeRef.current = true;
      setPhase("listening");
    } catch {
      setReply("Microphone unavailable — type instead.");
    }
  };

  /** Mic tap: greet once per session (Grok TTS on the shared primed <audio>), then listen. */
  const greetedRef = useRef(false);
  const greetingRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  /** Personalised greeting text + cache key (user id + text), resolved once per user. */
  const greetingRef2 = useRef<{ userId: string; text: string; key: string; profile: { first_name?: string | null; full_name?: string | null } | null } | null>(null);
  const resolveGreeting = async (): Promise<{ text: string; key: string; profile: { first_name?: string | null; full_name?: string | null } | null }> => {
    const uid = user?.id ?? "anon";
    if (greetingRef2.current?.userId === uid) return greetingRef2.current;
    let profile: { first_name?: string | null; full_name?: string | null } | null = null;
    if (user?.id) {
      const { data } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
      profile = data;
    }
    const text = greetingFor(profile, user?.user_metadata as Record<string, unknown> | null);
    const resolved = { userId: uid, text, key: `${uid}:${text}`, profile: { first_name: null, full_name: profile?.full_name ?? null } };
    greetingRef2.current = resolved;
    return resolved;
  };

  const resolveOpenGreeting = async (history: Array<{ role: string; text: string }>): Promise<string | null> => {
    if (!user?.id) return null;
    const resolved = await resolveGreeting();
    const name = firstNameFrom(resolved.profile, user.user_metadata as Record<string, unknown> | null);
    let hook: GreetingHook = null;
    try {
      const jobs = await listOpenDesignJobs();
      const ready = jobs.find((j) => j.status === "ready" && !j.announced_at);
      if (ready) hook = { kind: "design", revision: ready.current_revision || "Rev A", id: ready.id };
    } catch { /* greeting still works without the desk */ }
    if (!hook && (todayRef.current?.overdue_followups || 0) > 0) {
      hook = { kind: "attention", line: `You have ${todayRef.current?.overdue_followups} overdue follow-ups.`, id: `overdue-${todayRef.current?.overdue_followups}` };
    }
    if (!hook) {
      const lastUser = [...history].reverse().find((t) => t.role === "user");
      const topic = lastUser ? topicFromLastTurn(lastUser.text) : null;
      if (topic) hook = { kind: "carry", topic };
    }
    return greetingForOpen({ userId: user.id, name, hook }).text;
  };

  const fetchGrant = async (kind: "session" | "tools"): Promise<RealtimeGrant> => {
    const { data, error } = await supabase.functions.invoke("mandy-realtime", {
      body: { action: kind, tools: toolsFor(registry?.names() || []), context: getAssistantContext(), client_build: BUILD_ID, wait_for_finish: waitForFinishRef.current },
    });
    const d = (data ?? {}) as RealtimeGrant & { error?: string; off?: boolean; stale_client?: boolean; text?: string };
    if (d.off || d.stale_client) {
      const err = new Error(String(d.text || "Mandy is unavailable.")) as Error & { handled?: boolean };
      err.handled = true;
      throw err;
    }
    if (error || d.error || !d.session || (kind === "session" && !d.token)) {
      throw new Error(String(d.error || error?.message || "Voice link unavailable."));
    }
    return d;
  };

  const startRealtime = async (): Promise<boolean> => {
    setPhase("starting");
    const session = new MandyRealtimeSession({
      fetchGrant,
      execute: (name, args) => executeRef.current(name, args, { waitForQuoteTools: false }),
      ensureHandler: async (name) => {
        if (registry?.get(name)) return true;
        for (let i = 0; i < 40 && !registry?.get(name); i++) await sleep(100);
        return !!registry?.get(name);
      },
      listToolNames: () => registry?.names() || [],
      onPhase: (p) => { if (openRef.current) setPhase(p); },
      onLevel: setLevel,
      onHeard: (text, final) => {
        utterRef.current = text;
        if (!final) {
          setHeard(text);
          return;
        }
        if (text.trim()) {
          setTurns((cur) => commitUserTurn(cur, text));
        }
        setHeard("");
        setTyped("");
        if (isStopUtterance(text)) {
          realtimeRef.current?.halt();
          setMicMuted(true);
          setConfirm(null);
          setChoices([]);
          setStep(null);
          setPhase("idle");
          setReply("Stopped.");
          return;
        }
        if (isSignOffUtterance(text)) {
          realtimeRef.current?.interrupt();
          void signOffAndClose(text);
          return;
        }
        const waitToggle = waitForFinishUtterance(text);
        if (waitToggle != null && user?.id) {
          realtimeRef.current?.interrupt();
          void saveWaitForFinish(user.id, waitToggle).then(() => {
            waitForFinishRef.current = waitToggle;
            setWaitForFinish(waitToggle);
            realtimeRef.current?.setWaitForFinish(waitToggle);
            const line = waitToggle ? "I'll wait until you finish speaking." : "I'll go back to the usual turn-taking.";
            setReply(line);
            realtimeRef.current?.speakLine(line);
          }).catch(() => undefined);
          return;
        }
        if (pendingAttachRef.current.length || (chatAttachRef.current.length && /\b(photo|picture|plan|drawing|look|this)\b/i.test(text))) {
          if (pendingAttachRef.current.length) {
            chatAttachRef.current = pendingAttachRef.current;
            setAttachments([]);
          }
          realtimeRef.current?.interrupt();
          void runTurn(text);
          return;
        }
        if (confirmRef.current) {
          const voice = applyVoiceConfirm(true, text);
          if (voice === "run") { void runConfirmRef.current(); return; }
          if (voice === "cancel") { setConfirm(null); setReply("Cancelled — nothing was changed."); return; }
        }
        const recency = parseRecencyIntent(text);
        if (recency) {
          realtimeRef.current?.interrupt();
          void executeRef.current(recencyAction(recency), recency.sent ? { sent: true } : {}).then((r) => {
            if (r.choices?.length) setChoices(r.choices);
            if (r.cards?.length) {
              pendingCardsRef.current = r.cards;
              setCards(r.cards);
            }
            const line = r.message || "Done.";
            setReply(line);
            setTurns((cur) => attachAssistantCards(cur, line, r.cards));
            realtimeRef.current?.speakLine(line);
          });
          return;
        }
        const pending = choicesRef.current;
        if (pending.length) {
          const idx = matchSpokenChoice(text, pending);
          if (idx != null) { void pickChoice(pending[idx]); }
        }
      },
      onReply: (text, meta) => {
        const said = sayInChatPanel(formatReplyText(text));
        setReply(said);
        noteMandyTurn(utterRef.current, said);
        if (!said) return;
        if (meta?.filler) {
          setTurns((cur) => attachWorkingFiller(cur, said));
          return;
        }
        const cards = pendingCardsRef.current;
        pendingCardsRef.current = [];
        setTurns((cur) => attachAssistantCards(cur, said, cards.length ? cards : undefined));
      },
      onCards: (cards) => {
        pendingCardsRef.current = cards;
        setCards(cards);
        setTurns((cur) => {
          const cleaned = dropWorkingFillers(cur);
          const last = cleaned[cleaned.length - 1];
          if (last?.role === "assistant") return [...cleaned.slice(0, -1), { ...last, cards }];
          return cleaned;
        });
      },
      onChoices: (c) => {
        setChoices(c);
        if (c.length) useMandyDock.getState().setOpen(true);
      },
      onConfirm: (c) => {
        setConfirm(c);
        if (c) useMandyDock.getState().setOpen(true);
      },
      onWorking: setStep,
      onConnection: (state) => {
        setLive(state === "live");
        if (state === "disconnected") {
          setStep(null);
          setPhase("disconnected");
        }
      },
      onTrace: (kind, detail) => {
        audit(kind, detail, { ok: kind !== "socket_close", message: kind });
      },
      onFatal: (message) => {
        setLive(false);
        setLevel(0);
        setStep(null);
        setReply(message);
        setPhase("disconnected");
      },
      audioContext: getMandyAudioContext,
      mic: getMandyMicStream,
    }, { waitForFinish: waitForFinishRef.current });
    realtimeRef.current = session;
    session.setSpeakerMuted(mutedRef.current);
    session.setMicMuted(micMutedRef.current);
    session.setWaitForFinish(waitForFinishRef.current);
    try {
      const saved = user?.id ? loadMandyConversation(user.id, companyIdRef.current) : { turns: [], greeted: false, updatedAt: 0 };
      const history = (turnsRef.current.length ? turnsRef.current : saved.turns).map((t) => ({ role: t.role, text: t.text }));
      const greeting = await resolveOpenGreeting(history);
      await session.start({ greeting, history });
      if (greeting) {
        greetedOnceRef.current = true;
        setTurns((cur) => cur.some((t) => t.role === "assistant" && t.text === greeting) ? cur : [...cur, { role: "assistant", text: greeting }]);
        if (user?.id) saveMandyConversation(user.id, companyIdRef.current, { turns: turnsRef.current, greeted: true });
      }
      if (!openRef.current) { session.stop(); realtimeRef.current = null; return true; }
      setLive(true);
      voiceModeRef.current = true;
      return true;
    } catch (e) {
      session.stop();
      if (realtimeRef.current === session) realtimeRef.current = null;
      const handled = !!(e as { handled?: boolean }).handled;
      const msg = e instanceof Error ? e.message : "";
      // Missing function → old pipeline. A real refusal (plan off, stale tab, no key) is shown.
      if (handled || /not configured|voice link|client secret|unavailable/i.test(msg)) {
        setReply(msg || "Mandy is unavailable.");
        setPhase("idle");
        return true;
      }
      return false;
    }
  };

  const beginSession = async () => {
    unlockMandyVoiceFromTap(); // synchronous, inside the tap (idempotent)
    if (greetingRef.current || recRef.current || busyRef.current || realtimeRef.current) return; // double-start guard
    greetingRef.current = true;
    if (shouldPlayStartupChime({ muted: mutedRef.current, userId: user?.id })) {
      await playStartupChime(getMandyAudioContext());
      if (!openRef.current) { greetingRef.current = false; return; }
    }
    const clearGreet = () => setPhase((p) => (p === "greeting" || p === "starting" ? "idle" : p));
    const quoteMode = useMandyDock.getState().mode === "quote";
    try {
      if (!quoteMode && mandyRealtimeEnabled(import.meta.env.VITE_MANDY_REALTIME)) {
        const ok = await startRealtime();
        if (ok) return;
      }
      await greetThenListen({
        greeted: greetedRef,
        isCancelled: () => !openRef.current,
        beep: () => undefined,
        startListening: () => startListening(),
        speak: async (onStarted, shouldPlay) => {
          if (muted) throw new Error("muted");
          setPhase("starting");
          const g = await resolveGreeting();
          const bytes = await prefetchGreeting(g.key, g.text);
          if (!openRef.current) throw new Error("closed");
          if (!shouldPlay()) { clearGreet(); return; } // abandoned: keep cache, don't play
          const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
          try {
            const h = playOnSharedAudio(url, { startTimeoutMs: 2500, maxMs: 12000 });
            const ok = await h.started;
            if (!ok) throw new Error("no playback");
            if (!shouldPlay()) { h.cancel(); clearGreet(); return; }
            setPhase("greeting"); // only once audio is REALLY playing
            onStarted();
            await h.ended;
          } finally {
            URL.revokeObjectURL(url);
          }
        },
      });
    } finally {
      greetingRef.current = false;
      if (!realtimeRef.current) clearGreet();
    }
  };

  // Hands-free: when a reply's audio finishes, re-arm the mic (no beep) while
  // the dock is open and the session is in voice mode.
  useEffect(() => {
    setOnReplyEnded(() => {
      if (realtimeRef.current) return;
      if (openRef.current && voiceModeRef.current && !recRef.current && !busyRef.current) void startRef.current();
      else setPhase((p) => (p === "speaking" ? "idle" : p));
    });
    return () => setOnReplyEnded(null);
  }, [setOnReplyEnded]);

  useEffect(() => () => { recRef.current?.cancel(); realtimeRef.current?.stop(); cancel(); stopSharedAudio(); releaseMandyMic(); }, [cancel]);

  useEffect(() => {
    if (!user?.id) return;
    const cached = readWaitForFinishCache(user.id);
    waitForFinishRef.current = cached;
    setWaitForFinish(cached);
    void loadWaitForFinish(user.id).then((on) => {
      waitForFinishRef.current = on;
      setWaitForFinish(on);
      realtimeRef.current?.setWaitForFinish(on);
    }).catch(() => undefined);
  }, [user?.id]);

  const toggleWaitForFinish = (on: boolean) => {
    if (!user?.id) return;
    waitForFinishRef.current = on;
    setWaitForFinish(on);
    realtimeRef.current?.setWaitForFinish(on);
    void saveWaitForFinish(user.id, on).catch(() => undefined);
    void fetchGrant("tools").then((grant) => {
      if (grant.session) realtimeRef.current?.applySession(grant.session);
    }).catch(() => undefined);
  };
  // "Ask Mandy" / ops-panel "Voice": open + greet once + listen.
  const listenRequest = useMandyDock((s) => s.listenRequest);
  const startRef = useRef(startListening);
  startRef.current = startListening;
  const beginRef = useRef(beginSession);
  beginRef.current = beginSession;
  useEffect(() => { if (open) void beginRef.current(); }, [listenRequest, open]);
  // Pages (quote-mode card Confirm) ask Mandy to speak a result.
  const speakRequest = useMandyDock((s) => s.speakRequest);
  useEffect(() => {
    if (speakRequest && open) {
      setReply(speakRequest.text);
      setPhase("speaking");
      if (realtimeRef.current) realtimeRef.current.speakLine(speakRequest.text);
      else void speak(speakRequest.text);
    }
  }, [speakRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  const mode = useMandyDock((s) => s.mode);
  useEffect(() => {
    if (open) {
      const quoteMode = useMandyDock.getState().mode === "quote";
      if (ttsReady() && (quoteMode || !mandyRealtimeEnabled(import.meta.env.VITE_MANDY_REALTIME))) {
        void resolveGreeting().then((g) => prefetchGreeting(g.key, g.text)).catch(() => {});
      }
      return;
    }
    recRef.current?.cancel(); recRef.current = null;
    realtimeRef.current?.stop(); realtimeRef.current = null;
    cancel(); setPhase("idle"); setLive(false); setLevel(0); setMicMuted(false); setHeard("");
    stopSharedAudio();
    releaseMandyMic();
    voiceModeRef.current = false;
    autoSpokeRef.current = false;
    setHomeReady(false);
  }, [open, cancel]);

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 2800);
  };

  const addFiles = async (files: File[]) => {
    if (!user?.id || !companyId) {
      setAttachError("Sign in to a company before attaching a file.");
      return;
    }
    const check = validateIncomingFiles(files, pendingAttachRef.current.length);
    if (check.error) { setAttachError(check.error); return; }
    setAttachError(null);
    setUploading(true);
    try {
      const next: PendingAttachment[] = [];
      for (const file of check.accepted) next.push(await prepareAndUploadAttachment(file, companyId, user.id));
      setAttachments((cur) => [...cur, ...next]);
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : "Could not add that file.");
    } finally {
      setUploading(false);
    }
  };

  const speakOrShow = async (text: string) => {
    setReply(text);
    setTurns((cur) => [...cur, { role: "assistant", text }]);
    if (mutedRef.current) return;
    if (realtimeRef.current) realtimeRef.current.speakLine(text);
    else await speak(text);
  };

  const signOffAndClose = async (said?: string) => {
    const resolved = await resolveGreeting();
    const name = firstNameFrom(resolved.profile, user?.user_metadata as Record<string, unknown> | null);
    const line = signOffLine(name);
    if (said) setTurns((cur) => commitUserTurn(cur, said));
    await speakOrShow(line);
    if (user?.id) markSignedOff(user.id);
    window.setTimeout(() => setOpen(false), mutedRef.current ? 400 : 1600);
  };

  const closeMandy = async () => {
    const { isEveningClose } = await import("@/lib/mandy/openGreeting");
    if (isEveningClose() && user?.id) {
      await signOffAndClose();
      return;
    }
    setOpen(false);
  };

  useEffect(() => {
    if (!user?.id || !companyId) return;
    let live = true;
    const tick = async () => {
      try {
        const jobs = await listOpenDesignJobs();
        if (!live) return;
        const ready = jobs.filter((j) => j.status === "ready" && !j.announced_at);
        setDesignBadge(!openRef.current && ready.length > 0);
        if (ready.length && openRef.current) {
          const job = ready[0];
          designJobRef.current = job.id;
          const card = await drawingCard(job, companyId, user.id);
          const line = `${job.current_revision || "Rev A"} is back.`;
          setCards([card]);
          setTurns((cur) => [...cur, { role: "assistant", text: `The designer sent back ${job.current_revision || "Rev A"}.`, cards: [card] }]);
          setReply(line);
          if (!mutedRef.current) {
            if (realtimeRef.current) realtimeRef.current.speakLine(line);
            else void speak(line);
          }
          await markDesignAnnounced(job.id);
          setDesignBadge(false);
        } else if (openRef.current) {
          const working = jobs.find((j) => j.status !== "ready" && j.status !== "failed");
          if (working) {
            const label = statusLabel(working.status);
            setCards((cur) => cur.map((c) => c.designJobId === working.id ? { ...c, status: label, designStatus: working.status } : c));
            setTurns((cur) => cur.map((turn) => turn.cards?.some((c) => c.designJobId === working.id)
              ? { ...turn, cards: turn.cards.map((c) => c.designJobId === working.id ? { ...c, status: label, designStatus: working.status } : c) }
              : turn));
          }
        }
        if (ready.length && !openRef.current) {
          setNudge({ kind: "design", title: "Design ready", body: `${ready[0].current_revision || "Rev A"} is back from the designer.`, action: "Open" });
        }
      } catch { /* table may not be applied yet */ }
    };
    void tick();
    const id = window.setInterval(() => { void tick(); }, 4000);
    return () => { live = false; window.clearInterval(id); };
  }, [user?.id, companyId, speak]);

  const loadHome = async () => {
    try {
      const { data, error } = await supabase.functions.invoke("mandy-agent", { body: { action: "assistant_home" } });
      if (!error && data) {
        setToday((data as { today?: MandyToday }).today ?? null);
        setNudge((cur) => cur?.kind === "design" ? cur : ((data as { nudge?: MandyNudge | null }).nudge ?? null));
      }
    } finally {
      setHomeReady(true);
    }
  };

  const runAssistant = async (text: string, fallback?: string) => {
    unlockMandyVoiceFromTap();
    cancel();
    stopSharedAudio();
    const nextTurns = [...turnsRef.current, { role: "user" as const, text }];
    setTurns(nextTurns);
    setHeard(text);
    setReply("");
    setCards([]);
    setPending(null);
    setPhase("thinking");
    setStatusLine("Checking Field Lynk…");
    const { data, error } = await supabase.functions.invoke("mandy-agent", {
      body: { action: "assistant_chat", messages: nextTurns.map((t) => ({ role: t.role, content: t.text })) },
    });
    setStatusLine(null);
    setPhase("idle");
    if (error || !data) {
      const message = fallback || "I couldn't reach Mandy just now. Please try again.";
      setReply(message);
      setTurns([...nextTurns, { role: "assistant", text: message }]);
      if (!mutedRef.current) void speak(message);
      return;
    }
    const payload = data as { text?: string; cards?: MandyCard[]; pending?: MandyPending | null; error?: string; status?: string | null };
    if (payload.status) setStatusLine(payload.status);
    const replyText = payload.error || payload.text || "How can I help?";
    setReply(replyText);
    setCards(payload.cards || []);
    setPending(payload.pending ?? null);
    setTurns([...nextTurns, { role: "assistant", text: replyText, cards: payload.cards || [] }]);
    if (!mutedRef.current && replyText) void speak(replyText);
  };

  const showHomeReply = (userText: string, replyText: string, nextCards: MandyCard[] = []) => {
    unlockMandyVoiceFromTap();
    cancel();
    stopSharedAudio();
    setHeard(userText);
    setReply(replyText);
    setCards(nextCards);
    setPending(null);
    setStatusLine(null);
    setCards([]);
    setTurns([
      { role: "user", text: userText },
      { role: "assistant", text: replyText, cards: nextCards },
    ]);
    setPhase("idle");
    if (!mutedRef.current && replyText) {
      setPhase("speaking");
      void speak(replyText).finally(() => setPhase((p) => (p === "speaking" ? "idle" : p)));
    }
  };

  const confirmPending = async () => {
    if (!pending) return;
    setPhase("working");
    const { data, error } = await supabase.functions.invoke("mandy-agent", {
      body: { action: "assistant_confirm", confirm_token: pending.token },
    });
    setPhase("idle");
    setPending(null);
    if (error || !(data as { ok?: boolean } | null)?.ok) {
      const message = (data as { error?: string } | null)?.error || "That change was not saved.";
      setReply(message);
      setTurns((cur) => [...cur, { role: "assistant", text: message }]);
      return;
    }
    const payload = data as { text?: string; cards?: MandyCard[]; toast?: string };
    const message = payload.text || "Done.";
    setReply(message);
    setCards(payload.cards || []);
    setTurns((cur) => [...cur, { role: "assistant", text: message, cards: payload.cards || [] }]);
    showToast(payload.toast || message);
  };

  useEffect(() => {
    if (open && user) void loadHome();
    if (open && user) {
      const saved = loadMandyConversation(user.id, companyId);
      greetedOnceRef.current = saved.greeted;
      if (saved.turns.length) {
        setTurns(saved.turns);
        const lastAssistant = [...saved.turns].reverse().find((t) => t.role === "assistant");
        if (lastAssistant) setReply(lastAssistant.text);
      }
      hydratedRef.current = true;
    }
    if (!open) {
      setCards([]);
      setPending(null);
      setStatusLine(null);
      setHomeReady(false);
    }
  }, [open, user, companyId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user?.id || !hydratedRef.current) return;
    saveMandyConversation(user.id, companyId, { turns, greeted: greetedOnceRef.current || turns.length > 0 });
  }, [turns, user, companyId]);

  useEffect(() => {
    if (!open || !homeReady || muted || autoSpokeRef.current) return;
    if (mode === "quote" || listenRequest) return;
    if (mandyRealtimeEnabled(import.meta.env.VITE_MANDY_REALTIME)) return; // realtime session greets and listens
    autoSpokeRef.current = true;
    void (async () => {
      const text = await resolveOpenGreeting(turnsRef.current);
      if (!text || !openRef.current) return;
      setReply(text);
      setTurns((cur) => [...cur, { role: "assistant", text }]);
      greetedOnceRef.current = true;
      if (user?.id) saveMandyConversation(user.id, companyId, { turns: turnsRef.current, greeted: true });
      if (mutedRef.current) return;
      setPhase("greeting");
      await speak(text);
      if (openRef.current) setPhase((p) => (p === "greeting" || p === "speaking" ? "idle" : p));
    })();
  }, [open, homeReady, muted, mode, listenRequest, speak]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null;
  if (!open) return <MandyFab badge={designBadge} onOpen={() => { openMandyVoice(); }} />;

  return (
    <MandyDockView
      botName={assistantCfg.bot_name || "Mandy"}
      mode={mode}
      phase={phase}
      level={level}
      heard={heard}
      reply={reply}
      choices={choices}
      confirm={confirm}
      typed={typed}
      muted={muted}
      micMuted={micMuted}
      waitForFinish={waitForFinish}
      onToggleWaitForFinish={toggleWaitForFinish}
      live={live}
      step={step}
      today={today}
      nudge={nudge}
      turns={turns}
      cards={cards}
      pending={pending}
      toast={toast}
      statusLine={statusLine}
      home={turns.length === 0 && mode !== "quote"}
      attachments={attachments}
      attachError={attachError}
      uploading={uploading}
      onAttachFiles={(files) => { void addFiles(files); }}
      onRemoveAttachment={(id) => setAttachments((cur) => cur.filter((a) => a.id !== id))}
      onAttachDrawing={() => {
        void executeRef.current("attach_chat_file", { target: "quote" }).then((r) => {
          if (r.confirm) setConfirm(r.confirm);
          setReply(r.message);
        });
      }}
      onTyped={setTyped}
      onClose={() => { void closeMandy(); }}
      onNewChat={() => {
        if (user?.id) clearMandyConversation(user.id, companyId);
        greetedOnceRef.current = false;
        setTurns([]);
        setReply("");
        setHeard("");
        setCards([]);
        setPending(null);
        setChoices([]);
        setConfirm(null);
        realtimeRef.current?.stop();
        realtimeRef.current = null;
        void beginSession();
      }}
      onToggleMute={() => {
        setMuted((m) => {
          const next = !m;
          cancel();
          stopSharedAudio();
          realtimeRef.current?.setSpeakerMuted(next);
          if (next) setPhase((p) => (p === "speaking" || p === "greeting" ? "listening" : p));
          return next;
        });
      }}
      onStop={() => {
        setStep(null);
        setConfirm(null);
        setHeard("");
        setTyped("");
        setLevel(0);
        if (realtimeRef.current) {
          realtimeRef.current.halt();
          setMicMuted(true);
          setPhase("idle");
          setReply("Stopped.");
          return;
        }
        cancel();
        stopSharedAudio();
        busyRef.current = false;
        recRef.current?.cancel();
        recRef.current = null;
        setPhase("idle");
        setReply("Stopped.");
      }}
      onReconnect={() => {
        if (realtimeRef.current) realtimeRef.current.reconnect();
        else void beginSession();
      }}
      onMic={() => {
        unlockMandyVoiceFromTap();
        const session = realtimeRef.current;
        if (session) {
          if (phase === "disconnected") { session.reconnect(); return; }
          if (phase === "speaking" || phase === "greeting" || phase === "thinking" || phase === "working" || phase === "hearing") {
            session.interrupt();
            session.setMicMuted(false);
            setMicMuted(false);
            setStep(null);
            return;
          }
          const next = !micMutedRef.current;
          session.setMicMuted(next);
          setMicMuted(next);
          if (!next) setPhase("listening");
          return;
        }
        if (phase === "listening") void stopListening();
        else void beginSession();
      }}
      onSend={() => {
        const pending = pendingAttachRef.current;
        const v = typed.trim() || (!micMuted && heard.trim() && !typed ? heard.trim() : "") || (pending.length ? "Look at this photo." : "");
        setTyped("");
        if (!v) return;
        if (isSignOffUtterance(v)) { void signOffAndClose(v); return; }
        if (pending.length || chatAttachRef.current.length) {
          chatAttachRef.current = pending.length ? pending : chatAttachRef.current;
          setAttachments([]);
          setTurns((cur) => commitUserTurn(cur, v, refsOnly(chatAttachRef.current)));
          realtimeRef.current?.interrupt();
          void runTurn(v);
          return;
        }
        if (realtimeRef.current) {
          setHeard("");
          setTyped("");
          setTurns((cur) => commitUserTurn(cur, v));
          setPhase("thinking");
          const recency = parseRecencyIntent(v);
          if (recency) {
            void executeRef.current(recencyAction(recency), recency.sent ? { sent: true } : {}).then((r) => {
              if (r.choices?.length) setChoices(r.choices);
              if (r.cards?.length) setCards(r.cards);
              const line = r.message || "Done.";
              setReply(line);
              setTurns((cur) => [...cur, { role: "assistant", text: line, cards: r.cards }]);
              realtimeRef.current?.speakLine(line);
              setPhase("speaking");
            });
            return;
          }
          realtimeRef.current.sendUserText(v);
          return;
        }
        if (useMandyDock.getState().mode !== "quote") { void runAssistant(v); return; }
        voiceModeRef.current = false;
        void runTurn(v);
      }}
      onChip={(prompt) => {
        if (realtimeRef.current) {
          setHeard(prompt);
          setTurns((cur) => [...cur, { role: "user", text: prompt }]);
          setPhase("thinking");
          realtimeRef.current.sendUserText(prompt);
          return;
        }
        void runAssistant(prompt);
      }}
      onTodayStat={(stat: MandyHomeStat) => {
        const prompt = HOME_STAT_PROMPTS[stat];
        if (realtimeRef.current) {
          setHeard(prompt);
          setTurns((cur) => [...cur, { role: "user", text: prompt }]);
          setPhase("thinking");
          realtimeRef.current.sendUserText(prompt);
          return;
        }
        void runAssistant(prompt, homeStatFallback(stat, today));
      }}
      onNudge={() => {
        if (!nudge) return;
        const details = reviewNudgeDetails(nudge);
        showHomeReply(details.userText, details.reply, details.cards);
      }}
      onDismissNudge={() => {
        setNudge(null);
        showToast("Okay, I'll leave that for later.");
      }}
      onPendingConfirm={() => { void confirmPending(); }}
      onPendingCancel={() => { setPending(null); setReply("Cancelled — nothing was changed."); }}
      onOpenCard={(card) => {
        if (!card.href) return;
        setOpen(false);
        go(card.href);
      }}
      onChoice={(c) => void pickChoice(c)}
      onConfirm={() => void runConfirm()}
      onCancelConfirm={() => { setConfirm(null); setReply("Cancelled — nothing was changed."); }}
    />
  );
}
