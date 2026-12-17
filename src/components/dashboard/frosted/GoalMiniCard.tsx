import { useNavigate } from "react-router-dom";
import { Target } from "lucide-react";
import { formatRandWhole } from "@/lib/rand";
import { goalPace, randCompact, sumPaymentsBetween } from "@/lib/frostedDashboard";
import { todayInJohannesburg } from "@/lib/todaysJobs";
import { useFrostedData } from "./useFrostedData";

/** Sidebar "Monthly goal" mini card (admin, owner and sales; never techs). Hidden until there is a saved goal and real figures. */
export default function GoalMiniCard() {
  const navigate = useNavigate();
  const { money, goal: goalQ } = useFrostedData();
  const goal = goalQ.data?.goal ?? null;
  if (!money.data || goal == null) return null;
  const today = todayInJohannesburg();
  const revenue = sumPaymentsBetween(money.data.payments, `${today.slice(0, 7)}-01`, today);
  const pace = goalPace(revenue, goal);
  const width = Math.max(0, Math.min(100, pace.pct ?? 0));
  return (
    <button type="button" className="fd-goalmini" onClick={() => navigate("/admin")} data-testid="fd-goal-mini" title="Money received this month against the monthly goal">
      <span className="fd-gm-top"><Target className="h-4 w-4" aria-hidden="true" />Monthly goal<b>{pace.pct}%</b></span>
      <span className="fd-gm-bar" aria-hidden="true"><i style={{ width: `${width}%` }} /></span>
      <span className="fd-gm-sub"><span>{formatRandWhole(revenue)}</span><span>of {randCompact(goal)}</span></span>
    </button>
  );
}
