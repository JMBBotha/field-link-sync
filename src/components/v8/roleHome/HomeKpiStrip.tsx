import { useState } from "react";
import { Link } from "react-router-dom";
import type { HomeKpi } from "@/lib/homeKpis";
import { kpiBreakdown } from "@/lib/homeCardBreakdown";
import { HomeCardPeek } from "./HomeCardPeek";
import { HomeSourceSheet } from "./HomeSourceSheet";

/** Design 02 (16 Dec 2026): headline figures above the work. Jobs today sits on the jobs card. Two equal columns on phone, remaining tiles across from tablet up. */
export function HomeKpiStrip({ kpis }: { kpis: HomeKpi[] }) {
  const [open, setOpen] = useState<HomeKpi | null>(null);
  if (kpis.length === 0) return null;
  return (
    <div className="home-kpis" data-testid="home-kpis" data-count={kpis.length}>
      {kpis.map((k) => (
        <HomeCardPeek key={k.key} breakdown={kpiBreakdown(k)}>
          <Link
            to={k.href}
            className={k.solid ? "home-kpi is-solid" : "home-kpi"}
            data-testid={`home-kpi-${k.key}`}
            onClick={(event) => { event.preventDefault(); setOpen(k); }}
          >
            <span className="home-kpi-label">{k.label}</span>
            <span className="home-kpi-value">{k.value}</span>
            <span className="home-kpi-sub">{k.sub}</span>
          </Link>
        </HomeCardPeek>
      ))}
      {open && (
        <HomeSourceSheet title={open.label} breakdown={kpiBreakdown(open)} href={open.href} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
