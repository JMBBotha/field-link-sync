import { useRef, useState, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { HomeCardBreakdown } from "@/lib/homeCardBreakdown";

/** True when the primary pointer can hover, which is a mouse or trackpad. A phone reports hover: none. */
function canHover(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(hover: hover)").matches;
}

export function HomeCardPeekBody({ breakdown, hideTitle = false }: { breakdown: HomeCardBreakdown; hideTitle?: boolean }) {
  return (
    <div className="home-card-peek" data-testid="home-card-peek">
      {!hideTitle && <b className="home-card-peek-title">{breakdown.title}</b>}
      <ul>
        {breakdown.lines.map((line, i) => (
          <li key={`${line.label}-${i}`} className={line.value ? undefined : "is-note"}>
            <span>{line.label}</span>
            {line.value ? <b>{line.value}</b> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Desktop: hover or focus shows a short breakdown. A click still follows the card.
 * Phone: a tap still follows the card. Tap-and-hold shows the same breakdown and does not follow.
 */
export function HomeCardPeek({
  breakdown,
  children,
  className,
}: {
  breakdown?: HomeCardBreakdown | null;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const held = useRef(false);
  if (!breakdown) return <>{children}</>;
  const clearClose = () => {
    if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const scheduleClose = () => {
    clearClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), 180);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          className={className ? `home-card-peek-anchor ${className}` : "home-card-peek-anchor"}
          data-card-info=""
          onMouseEnter={() => {
            if (!canHover()) return;
            clearClose();
            setOpen(true);
          }}
          onMouseLeave={() => { if (canHover()) scheduleClose(); }}
          onFocus={() => { clearClose(); setOpen(true); }}
          onBlur={() => scheduleClose()}
          onClick={(event) => {
            if (!held.current) return;
            event.preventDefault();
            event.stopPropagation();
            held.current = false;
          }}
          onPointerDown={(event) => {
            if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
            const timer = window.setTimeout(() => {
              held.current = true;
              setOpen(true);
            }, 450);
            const end = () => {
              window.clearTimeout(timer);
              window.removeEventListener("pointerup", end);
              window.removeEventListener("pointercancel", end);
            };
            window.addEventListener("pointerup", end);
            window.addEventListener("pointercancel", end);
          }}
          onContextMenu={(event) => { if (!canHover()) event.preventDefault(); }}
        >
          {children}
        </span>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        side="bottom"
        className="home-peek-card w-80 max-w-[calc(100vw-24px)] p-3"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseEnter={() => { if (canHover()) clearClose(); }}
        onMouseLeave={() => { if (canHover()) scheduleClose(); }}
      >
        <HomeCardPeekBody breakdown={breakdown} />
      </PopoverContent>
    </Popover>
  );
}
