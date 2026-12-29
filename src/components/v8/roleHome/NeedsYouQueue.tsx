import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { Glass } from "./chrome";
import type { NeedsYouAction, NeedsYouItem } from "@/lib/needsYou";
import "./needsYou.css";

/**
 * Presentational "Needs you" queue. `onAction` runs the real action and resolves true when it
 * went through (false when the user cancelled a confirm or it failed). Only then does the card
 * play its tick → collapse → slide-up and leave the list, and the header count drops.
 */
export type NeedsYouHandler = (item: NeedsYouItem, action: NeedsYouAction) => Promise<boolean> | boolean;

const TICK_MS = 450;

export function NeedsYouQueue({ items, loading = false, onAction, onOpen }: {
  items: NeedsYouItem[];
  loading?: boolean;
  onAction: NeedsYouHandler;
  onOpen?: (href: string) => void;
}) {
  const reduced = useReducedMotion();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [ticked, setTicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)); }, []);

  // Items that came back from the server as still open after being handled stay hidden only
  // until the refetch drops them; if a refetch returns them again they are shown again.
  const visible = items.filter((i) => !done.has(i.id));
  const count = visible.length;

  const run = async (item: NeedsYouItem, action: NeedsYouAction) => {
    if (action.key === "open") {
      if (action.href) onOpen?.(action.href);
      return;
    }
    if (busy) return;
    setBusy(item.id);
    let ok = false;
    try { ok = await onAction(item, action); } catch { ok = false; }
    setBusy(null);
    if (!ok) return;
    setTicked(item.id);
    const t = window.setTimeout(() => {
      setDone((prev) => new Set(prev).add(item.id));
      setTicked(null);
    }, reduced ? 0 : TICK_MS);
    timers.current.push(t);
  };

  const dur = reduced ? 0 : 0.28;

  return (
    <Glass className="rh-card ny-card" testId="needs-you-queue">
      <div className="rh-head">
        <h2>Needs you</h2>
        <span className="rh-count ny-count" data-testid="needs-you-count" aria-live="polite">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={count}
              initial={reduced ? false : { y: -10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { y: 10, opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.2 }}
              style={{ display: "inline-block" }}
            >{count}</motion.span>
          </AnimatePresence>
        </span>
      </div>
      {loading && items.length === 0 ? (
        <p className="rh-muted" data-testid="needs-you-loading">Checking…</p>
      ) : count === 0 ? (
        <p className="rh-muted ny-empty" data-testid="needs-you-empty">Nothing needs you right now</p>
      ) : (
        <ul className="ny-list" data-testid="needs-you-list">
          <AnimatePresence initial={false}>
            {visible.map((item) => {
              const isTicked = ticked === item.id;
              return (
                <motion.li
                  key={item.id}
                  layout={!reduced}
                  className="ny-item"
                  data-testid={`needs-you-item-${item.kind}`}
                  data-kind={item.kind}
                  initial={false}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
                  transition={{ duration: dur, ease: "easeOut" }}
                >
                  <div className="ny-text">
                    <span className="ny-tag">{item.tag}</span>
                    <a className="ny-title" href={item.href} onClick={(e) => { if (onOpen) { e.preventDefault(); onOpen(item.href); } }}>{item.title}</a>
                    <span className="ny-detail">{item.detail}</span>
                  </div>
                  <div className="ny-actions">
                    <button
                      type="button"
                      className={`ny-btn ny-primary${isTicked ? " ny-ticked" : ""}`}
                      data-testid="needs-you-primary"
                      disabled={busy === item.id || isTicked}
                      onClick={() => void run(item, item.primary)}
                      aria-label={isTicked ? "Done" : item.primary.label}
                    >
                      {isTicked ? <Check className="ny-check" aria-hidden="true" /> : item.primary.label}
                    </button>
                    <button
                      type="button"
                      className="ny-btn ny-secondary"
                      data-testid="needs-you-secondary"
                      disabled={busy === item.id || isTicked}
                      onClick={() => void run(item, item.secondary)}
                    >{item.secondary.label}</button>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </Glass>
  );
}

export default NeedsYouQueue;
