import { Link } from "react-router-dom";
import type { HomeKpi } from "@/lib/homeKpis";
import { kpiBreakdown } from "@/lib/homeCardBreakdown";
import { HomeCardPeek } from "./HomeCardPeek";

/** Design 02 (16 Dec 2026): headline figures above the work. Jobs today sits on the jobs card. Two equal columns on phone, remaining tiles across from tablet up. */
export function HomeKpiStrip({ kpis }: { kpis: HomeKpi[] }) {
  if (kpis.length === 0) return null;
  return (
    <div className="home-kpis" data-testid="home-kpis" data-count={kpis.length}>
      {kpis.map((k) => (
        <HomeCardPeek key={k.key} breakdown={kpiBreakdown(k)}>
          <Link to={k.href} className={k.solid ? "home-kpi is-solid" : "home-kpi"} data-testid={`home-kpi-${k.key}`}>
            <span className="home-kpi-label">{k.label}</span>
            <span className="home-kpi-value">{k.value}</span>
            <span className="home-kpi-sub">{k.sub}</span>
          </Link>
        </HomeCardPeek>
      ))}
    </div>
  );
}
