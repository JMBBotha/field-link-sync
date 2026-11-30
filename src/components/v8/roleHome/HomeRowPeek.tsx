import { useRef, useState, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { HomeRowDetail } from "@/lib/homeRowPlace";

/** True when the primary pointer can hover, which is a mouse or trackpad. A phone reports hover: none. */
function canHover(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(hover: hover)").matches;
}

function Fact({ label, value, money }: { label: string; value: string | null; money?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd className={money ? "is-money" : undefined}>{value}</dd>
    </div>
  );
}

export function HomeRowPeekBody({ detail }: { detail: HomeRowDetail }) {
  const status = [detail.status, detail.sentOn ? `Sent ${detail.sentOn}` : null, detail.viewedOn ? `Viewed ${detail.viewedOn}` : null].filter(Boolean).join(" · ");
  return (
    <dl className="home-peek" data-testid="home-row-peek">
      <Fact label="Client" value={detail.client} />
      <Fact label="Project" value={detail.projectHouse} />
      <Fact label="Site" value={detail.siteAddress} />
      <Fact label="Number" value={detail.ref} />
      <Fact label="Amount" value={detail.amount} money />
      <Fact label="Status" value={status || null} />
      <Fact label="Created" value={detail.createdOn} />
      {detail.linesLabel && detail.lines.length > 0 && (
        <div>
          <dt>{detail.linesLabel}</dt>
          <dd>{detail.lines.join(" · ")}</dd>
        </div>
      )}
    </dl>
  );
}

/**
 * Desktop: hover or focus opens the card, and a click still follows the row.
 * Touch: a tap or a long-press on this info area opens the card and does not follow the row.
 * The card is portaled, so the row stays the same height.
 */
export function HomeRowPeek({ detail, children, forceOpen = false }: { detail?: HomeRowDetail | null; children: ReactNode; forceOpen?: boolean }) {
  const [open, setOpen] = useState(forceOpen);
  const closeTimer = useRef<number | null>(null);
  const held = useRef(false);
  if (!detail) return <>{children}</>;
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
          className="rh-peek"
          data-row-info=""
          tabIndex={0}
          aria-label={`Details for ${detail.client}`}
          onMouseEnter={() => {
            if (!canHover()) return;
            clearClose();
            setOpen(true);
          }}
          onMouseLeave={() => { if (canHover()) scheduleClose(); }}
          onFocus={() => { clearClose(); setOpen(true); }}
          onBlur={() => scheduleClose()}
          onClick={(event) => {
            if (canHover()) return;
            event.preventDefault();
            event.stopPropagation();
            if (held.current) {
              held.current = false;
              return;
            }
            setOpen((value) => !value);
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
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            setOpen((value) => !value);
          }}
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
        <HomeRowPeekBody detail={detail} />
      </PopoverContent>
    </Popover>
  );
}
