import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import type { HomeCardBreakdown } from "@/lib/homeCardBreakdown";
import { HomeCardPeekBody } from "./HomeCardPeek";
import "./roleHome.css";

/** Phone and desktop: tap opens this card's own breakdown, then the source list. */
export function HomeSourceSheet({
  title,
  breakdown,
  href,
  action = "Open the list",
  onClose,
  children,
}: {
  title: string;
  breakdown?: HomeCardBreakdown | null;
  href?: string;
  action?: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="home-source-sheet" data-testid="home-source-sheet">
      <button type="button" className="home-source-sheet-dim" aria-label="Close breakdown" onClick={onClose} />
      <div className="home-source-sheet-panel" role="dialog" aria-modal="true" aria-label={title}>
        <div className="home-source-sheet-head">
          <h2>{title}</h2>
          <button type="button" data-testid="home-source-sheet-close" onClick={onClose}>Close</button>
        </div>
        {breakdown ? <HomeCardPeekBody breakdown={breakdown} hideTitle /> : null}
        {children}
        {href ? <Link to={href} className="home-source-sheet-go" data-testid="home-source-sheet-go" onClick={onClose}>{action}</Link> : null}
      </div>
    </div>,
    document.body,
  );
}
